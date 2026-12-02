import { Controller, Get, Module, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type NestNodeApplication, NodeAdapter, type NodeRequest } from '@nestjs/platform-node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addressKey, clientAddressOf, TRUSTED_PROXIES } from './client-address.js';

@Controller()
class EchoController {
  @Get('ip')
  ip(@Req() request: NodeRequest) {
    return request.ip;
  }

  @Get('client')
  client(@Req() request: NodeRequest) {
    return clientAddressOf(request);
  }
}

@Module({ controllers: [EchoController] })
class EchoModule {}

/** A Nest application on the NodeAdapter, set up as in main.ts. */
let adapter: NodeAdapter;
let app: NestNodeApplication;

beforeAll(async () => {
  adapter = new NodeAdapter({ trustProxy: TRUSTED_PROXIES });
  app = await NestFactory.create<NestNodeApplication>(EchoModule, adapter, { logger: false });
  await app.init();
});

afterAll(() => app.close());

const ask = (path: string, remoteAddress: string, forwardedFor: string) =>
  adapter.inject({ method: 'GET', url: path, remoteAddress, headers: { 'x-forwarded-for': forwardedFor } });

describe('addressKey', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['::ffff:cb00:7107', '203.0.113.7'],
    ['2001:db8:1:2:aaaa::1', '2001:db8:1:2::/64'],
    ['2001:DB8:0001:0002:ffff:ffff:ffff:ffff', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
  ])('keys %s as %s', (ip, key) => {
    expect(addressKey(ip)).toBe(key);
  });

  it('refuses what is not an IP address', () => {
    expect(() => addressKey('not-an-ip')).toThrow(TypeError);
  });
});

describe('TRUSTED_PROXIES', () => {
  it.each([
    ['127.0.0.1', '203.0.113.7', '203.0.113.7'],
    ['::1', '203.0.113.7', '203.0.113.7'],
    ['172.18.0.5', '203.0.113.7', '203.0.113.7'],
    ['fd00::5', '203.0.113.7', '203.0.113.7'],
    ['169.254.1.1', '203.0.113.7', '203.0.113.7'],
    ['::ffff:172.18.0.1', '203.0.113.7', '203.0.113.7'],
    ['198.51.100.9', '203.0.113.7', '198.51.100.9'],
    ['127.0.0.1', '6.6.6.6, 203.0.113.7', '203.0.113.7'],
  ])('from %s forwarding %s, the client is %s', async (remoteAddress, forwardedFor, ip) => {
    expect((await ask('/ip', remoteAddress, forwardedFor)).body).toBe(ip);
  });
});

describe('clientAddressOf', () => {
  it.each([
    { forwarded: 'an address', forwardedFor: '203.0.113.7', ip: '203.0.113.7' },
    // The adapter takes this for the client's address: each such string would be a fresh key.
    { forwarded: '8 000 characters that are not an address', forwardedFor: 'x'.repeat(8000), ip: '127.0.0.1' },
  ])('from 127.0.0.1 forwarding $forwarded, the client is $ip', async ({ forwardedFor, ip }) => {
    expect((await ask('/client', '127.0.0.1', forwardedFor)).body).toBe(ip);
  });
});
