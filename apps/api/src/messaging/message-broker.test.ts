import { EventEmitter } from 'node:events';
import amqp, { type ChannelModel, type ConsumeMessage } from 'amqplib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceUnavailableError } from '../common/errors.js';
import { EVENTS_EXCHANGE, MessageBroker, Queue } from './message-broker.js';

vi.mock('amqplib', () => ({ default: { connect: vi.fn() } }));

type Deliver = (message: ConsumeMessage | null) => void;

/** One AMQP channel, as much of it as the broker uses; it records what is done with it. */
class FakeChannel extends EventEmitter {
  readonly deliver = new Map<string, Deliver>();
  readonly sent: { queue: string; payload: unknown; persistent?: boolean }[] = [];
  readonly published: { exchange: string; key: string; payload: unknown }[] = [];
  readonly settled: { message: ConsumeMessage; outcome: 'ack' | 'requeue' | 'dead-letter' }[] = [];
  readonly waiting: string[] = [];
  /** Whether the broker refuses to confirm what is sent. */
  rejectSends = false;

  assertQueue = async (name: string) => ({ queue: name || 'amq.gen-events' });
  assertExchange = async () => undefined;
  bindQueue = async () => undefined;
  prefetch = async () => undefined;
  consume = async (queue: string, deliver: Deliver) => void this.deliver.set(queue, deliver);
  ack = (message: ConsumeMessage) => void this.settled.push({ message, outcome: 'ack' });
  nack = (message: ConsumeMessage, _allUpTo: boolean, requeue: boolean) =>
    void this.settled.push({ message, outcome: requeue ? 'requeue' : 'dead-letter' });
  sendToQueue = (
    queue: string,
    content: Buffer,
    options: { persistent?: boolean },
    confirm: (error?: Error) => void,
  ) => {
    this.sent.push({ queue, payload: JSON.parse(content.toString()), persistent: options.persistent });
    confirm(this.rejectSends ? new Error('nack') : undefined);
    return true;
  };
  publish = (exchange: string, key: string, content: Buffer) => {
    this.published.push({ exchange, key, payload: JSON.parse(content.toString()) });
    return true;
  };
  get = async (queue: string) => {
    const content = this.waiting.shift();
    return content === undefined ? false : { content: Buffer.from(content), fields: { routingKey: queue } };
  };
  checkQueue = async () => ({ messageCount: this.waiting.length });
}

const message = (payload: string, { redelivered = false, routingKey = '' } = {}) =>
  ({ content: Buffer.from(payload), fields: { redelivered, routingKey } }) as unknown as ConsumeMessage;

/**
 * A broker over a fake amqplib. Nothing is connected until `connect()`,
 * which runs the broker's setup on fresh channels, as amqplib does after
 * every (re)connect, and returns them.
 */
async function broker() {
  const connection = Object.assign(new EventEmitter(), { close: async () => undefined });
  let setup: (model: ChannelModel) => Promise<void> = async () => undefined;
  vi.mocked(amqp.connect).mockImplementation((async (_url: unknown, options: { recovery: { setup: typeof setup } }) => {
    setup = options.recovery.setup;
    return connection;
  }) as never);
  const instance = new MessageBroker();
  await instance.onModuleInit();

  const connect = async () => {
    const confirm = new FakeChannel();
    const others: FakeChannel[] = [];
    const model = {
      createConfirmChannel: async () => confirm,
      createChannel: async () => {
        const channel = new FakeChannel();
        others.push(channel);
        return channel;
      },
    };
    await setup(model as unknown as ChannelModel);
    return { confirm, others };
  };
  const disconnect = () => connection.emit('disconnect', new Error('gone'));
  return { broker: instance, connect, disconnect };
}

/** Lets the handlers the broker started without awaiting them run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => {
  vi.useRealTimers();
});

describe('MessageBroker.publish', () => {
  it('sends a persistent message and resolves once the broker confirms it', async () => {
    const { broker: b, connect } = await broker();
    const { confirm } = await connect();
    await b.publish(Queue.JUDGE, { submissionId: 5 });
    expect(confirm.sent).toEqual([{ queue: Queue.JUDGE, payload: { submissionId: 5 }, persistent: true }]);
  });

  it('fails with 503 when the broker does not confirm the message', async () => {
    const { broker: b, connect } = await broker();
    const { confirm } = await connect();
    confirm.rejectSends = true;
    await expect(b.publish(Queue.JUDGE, {})).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  describe('without a connection', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it('fails with 503 when no connection comes within five seconds', async () => {
      const { broker: b } = await broker();
      const publishing = b.publish(Queue.JUDGE, {});
      const outcome = expect(publishing).rejects.toBeInstanceOf(ServiceUnavailableError);
      await vi.advanceTimersByTimeAsync(5000);
      await outcome;
    });

    it('goes through once the connection comes in time', async () => {
      const { broker: b, connect } = await broker();
      const publishing = b.publish(Queue.JUDGE, { submissionId: 5 });
      await vi.advanceTimersByTimeAsync(4000);
      const { confirm } = await connect();
      await publishing;
      expect(confirm.sent).toHaveLength(1);
    });

    it('waits for a new connection after the old one is lost', async () => {
      const { broker: b, connect, disconnect } = await broker();
      await connect();
      disconnect();
      const outcome = expect(b.publish(Queue.JUDGE, {})).rejects.toBeInstanceOf(ServiceUnavailableError);
      await vi.advanceTimersByTimeAsync(5000);
      await outcome;
    });
  });
});

describe('MessageBroker.consume', () => {
  it('hands each message to the handler and acknowledges it once handled', async () => {
    const { broker: b, connect } = await broker();
    const handled: unknown[] = [];
    b.consume(Queue.WRITES, 4, async (payload) => void handled.push(payload));
    const { others } = await connect();
    const delivered = message('{"op":"insert"}');
    others[0]!.deliver.get(Queue.WRITES)!(delivered);
    await settle();
    expect({ handled, settled: others[0]!.settled }).toEqual({
      handled: [{ op: 'insert' }],
      settled: [{ message: delivered, outcome: 'ack' }],
    });
  });

  it('retries a message whose handler fails the first time', async () => {
    const { broker: b, connect } = await broker();
    b.consume(Queue.WRITES, 1, async () => {
      throw new Error('database down');
    });
    const { others } = await connect();
    others[0]!.deliver.get(Queue.WRITES)!(message('{}'));
    await settle();
    expect(others[0]!.settled.map((s) => s.outcome)).toEqual(['requeue']);
  });

  it('dead-letters a message whose handler fails again on redelivery', async () => {
    const { broker: b, connect } = await broker();
    b.consume(Queue.WRITES, 1, async () => {
      throw new Error('bad command');
    });
    const { others } = await connect();
    others[0]!.deliver.get(Queue.WRITES)!(message('{}', { redelivered: true }));
    await settle();
    expect(others[0]!.settled.map((s) => s.outcome)).toEqual(['dead-letter']);
  });

  it('starts consuming again after a reconnect', async () => {
    const { broker: b, connect, disconnect } = await broker();
    b.consume(Queue.WRITES, 1, async () => undefined);
    await connect();
    disconnect();
    const { others } = await connect();
    expect(others[0]!.deliver.has(Queue.WRITES)).toBe(true);
  });

  it('starts right away when registered after the connection is up', async () => {
    const { broker: b, connect } = await broker();
    const { others } = await connect();
    b.consume(Queue.WRITES, 1, async () => undefined);
    await settle();
    expect(others[0]?.deliver.has(Queue.WRITES)).toBe(true);
  });
});

describe('MessageBroker.subscribe', () => {
  it("hands each event's routing key and payload to the handler", async () => {
    const { broker: b, connect } = await broker();
    const heard: [string, unknown][] = [];
    b.subscribe('submission.*', (key, payload) => void heard.push([key, payload]));
    const { others } = await connect();
    others[0]!.deliver.get('amq.gen-events')!(message('{"verdict":20}', { routingKey: 'submission.5' }));
    expect(heard).toEqual([['submission.5', { verdict: 20 }]]);
  });

  it('drops an event it cannot read instead of failing', async () => {
    const { broker: b, connect } = await broker();
    const handler = vi.fn();
    b.subscribe('submission.*', handler);
    const { others } = await connect();
    expect(() => others[0]!.deliver.get('amq.gen-events')!(message('not json'))).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('MessageBroker.announce', () => {
  it('publishes the event on the events exchange', async () => {
    const { broker: b, connect } = await broker();
    const { confirm } = await connect();
    b.announce('submission.5', { verdict: 20 });
    expect(confirm.published).toEqual([{ exchange: EVENTS_EXCHANGE, key: 'submission.5', payload: { verdict: 20 } }]);
  });

  it('does nothing without a connection', async () => {
    const { broker: b } = await broker();
    expect(() => b.announce('submission.5', {})).not.toThrow();
  });
});

describe('MessageBroker.pull', () => {
  it('returns the next message, then nothing once the queue is empty', async () => {
    const { broker: b, connect } = await broker();
    const { confirm } = await connect();
    confirm.waiting.push('{"submissionId":5}');
    expect([await b.pull(Queue.JUDGE), await b.pull(Queue.JUDGE)]).toEqual([{ submissionId: 5 }, undefined]);
  });
});

describe('MessageBroker.depth', () => {
  it('returns how many messages the queue holds', async () => {
    const { broker: b, connect } = await broker();
    const { confirm } = await connect();
    confirm.waiting.push('{}', '{}');
    expect(await b.depth(Queue.JUDGE)).toBe(2);
  });
});
