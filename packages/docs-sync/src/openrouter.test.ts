import { type } from 'arktype';
import { describe, expect, it } from 'vitest';
import { complete, ModelError } from './openrouter.ts';

const Reply = type({ ok: 'boolean' });

interface Call {
  url: string;
  init: RequestInit;
}

function scripted(replies: (() => Response)[]): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const queue = [...replies];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const reply = queue.shift();
    if (!reply) throw new Error('unexpected request');
    return reply();
  }) as typeof fetch;
  return { fetch: fake, calls };
}

const reply = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
const failure = (status: number) => new Response('{}', { status });

function messageBody(call: Call): {
  model: string;
  models: string[];
  messages: { role: string; content: string }[];
  response_format: { type: string; json_schema: { name: string; strict: boolean; schema: unknown } };
  provider: { require_parameters: boolean };
  temperature: number;
} {
  return JSON.parse(String(call.init.body));
}

const config = { model: 'openai/gpt-6.2-sol', fallbacks: ['google/gemini-4-neon'], apiKey: 'secret' };
const request = { system: 'You write docs.', user: 'The page.', schemaName: 'Answer', schema: Reply };

describe('complete', () => {
  it('returns the parsed reply and sends the structured request', async () => {
    const { fetch, calls } = scripted([() => reply('{"ok":true}')]);

    await expect(complete(config, request, { fetch, sleep: async () => {} })).resolves.toEqual({ ok: true });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(calls[0]?.init.headers).toMatchObject({ Authorization: 'Bearer secret' });
    expect(messageBody(calls[0] as Call)).toMatchObject({
      model: 'openai/gpt-6.2-sol',
      models: ['openai/gpt-6.2-sol', 'google/gemini-4-neon'],
      messages: [
        { role: 'system', content: 'You write docs.' },
        { role: 'user', content: 'The page.' },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'Answer', strict: false, schema: Reply.toJsonSchema() },
      },
      provider: { require_parameters: true },
      temperature: 0.2,
    });
  });

  it('retries a 429 answer after two seconds', async () => {
    const sleeps: number[] = [];
    const { fetch } = scripted([() => failure(429), () => reply('{"ok":true}')]);

    await expect(complete(config, request, { fetch, sleep: async (ms) => void sleeps.push(ms) })).resolves.toEqual({
      ok: true,
    });

    expect(sleeps).toEqual([2000]);
  });

  it('rejects after three 503 answers, sleeping two then eight seconds', async () => {
    const sleeps: number[] = [];
    const { fetch } = scripted([() => failure(503), () => failure(503), () => failure(503)]);

    await expect(complete(config, request, { fetch, sleep: async (ms) => void sleeps.push(ms) })).rejects.toThrow(
      ModelError,
    );
    expect(sleeps).toEqual([2000, 8000]);
  });

  it('asks once more when the reply is not JSON, quoting the previous reply', async () => {
    const { fetch, calls } = scripted([() => reply('not json'), () => reply('{"ok":true}')]);

    await expect(complete(config, request, { fetch, sleep: async () => {} })).resolves.toEqual({ ok: true });

    const messages = messageBody(calls[1] as Call).messages;
    expect(messages.at(-2)).toEqual({ role: 'assistant', content: 'not json' });
    expect(messages.at(-1)?.role).toBe('user');
    expect(messages.at(-1)?.content).toMatch(/^Your reply was not valid/);
  });

  it('rejects when two replies fail the schema', async () => {
    const { fetch } = scripted([() => reply('{"ok":"yes"}'), () => reply('{"ok":"yes"}')]);

    await expect(complete(config, request, { fetch, sleep: async () => {} })).rejects.toThrow(ModelError);
  });

  it('uses an injected base URL', async () => {
    const { fetch, calls } = scripted([() => reply('{"ok":true}')]);

    await complete({ ...config, baseUrl: 'https://example.test/v1' }, request, { fetch, sleep: async () => {} });

    expect(calls[0]?.url).toBe('https://example.test/v1/chat/completions');
  });

  it('rejects a non-retryable HTTP error without sleeping', async () => {
    const sleeps: number[] = [];
    const { fetch } = scripted([() => failure(400)]);

    await expect(complete(config, request, { fetch, sleep: async (ms) => void sleeps.push(ms) })).rejects.toThrow(
      'OpenRouter answered 400',
    );
    expect(sleeps).toEqual([]);
  });

  it('rejects a reply without message content', async () => {
    const { fetch } = scripted([() => new Response(JSON.stringify({ choices: [] }), { status: 200 })]);

    await expect(complete(config, request, { fetch, sleep: async () => {} })).rejects.toThrow(
      'OpenRouter reply had no message content',
    );
  });
});
