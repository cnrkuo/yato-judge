import { Controller, Get, Module, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type NestNodeApplication, NodeAdapter, type NodeRequest } from '@nestjs/platform-node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addressKey, clientAddressOf } from './client-address.js';

@Controller()
class EchoController {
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
  adapter = new NodeAdapter();
  app = await NestFactory.create<NestNodeApplication>(EchoModule, adapter, { logger: false });
  await app.init();
});

afterAll(() => app.close());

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

const SECRET = 'a-proxy-secret-of-forty-characters-00000';
const request = (remoteAddress: string, headers: Record<string, string> = {}) => ({
  headers,
  socket: { remoteAddress },
});

describe('clientAddressOf without PROXY_SECRET', () => {
  it.each([
    ['127.0.0.1', '203.0.113.7', '203.0.113.7'],
    ['::1', '203.0.113.7', '203.0.113.7'],
    ['::ffff:127.0.0.1', '203.0.113.7', '203.0.113.7'],
    // Lab machines and containers have private addresses too: only the web
    // server on this very host is believed.
    ['172.18.0.5', '203.0.113.7', '172.18.0.5'],
    ['192.168.222.30', '192.168.222.27', '192.168.222.30'],
    ['fd00::5', '203.0.113.7', 'fd00::5'],
    ['169.254.1.1', '203.0.113.7', '169.254.1.1'],
    ['198.51.100.9', '203.0.113.7', '198.51.100.9'],
    // The right-most entry is the one the web server wrote.
    ['127.0.0.1', '6.6.6.6, 203.0.113.7', '203.0.113.7'],
  ])('from %s forwarding %s, the client is %s', (remoteAddress, forwardedFor, ip) => {
    expect(clientAddressOf(request(remoteAddress, { 'x-forwarded-for': forwardedFor }), '')).toBe(ip);
  });

  it('takes the peer at its own address when what it forwards is not an IP address', () => {
    // Each such string would otherwise be a fresh rate-limit key.
    expect(clientAddressOf(request('127.0.0.1', { 'x-forwarded-for': 'x'.repeat(8000) }), '')).toBe('127.0.0.1');
  });

  it('reads real requests', async () => {
    const ask = (remoteAddress: string) =>
      adapter.inject({ method: 'GET', url: '/client', remoteAddress, headers: { 'x-forwarded-for': '203.0.113.7' } });
    expect((await ask('127.0.0.1')).body).toBe('203.0.113.7');
    expect((await ask('172.18.0.5')).body).toBe('172.18.0.5');
  });
});

describe('clientAddressOf with PROXY_SECRET', () => {
  const forwarded = { 'x-forwarded-for': '203.0.113.7' };

  it('believes X-Forwarded-For from any peer that sends the secret, as the web server does', () => {
    expect(clientAddressOf(request('172.18.0.5', { ...forwarded, 'x-proxy-secret': SECRET }), SECRET)).toBe(
      '203.0.113.7',
    );
  });

  it('takes everyone else at their own address, loopback included', () => {
    expect(clientAddressOf(request('192.168.222.30', forwarded), SECRET)).toBe('192.168.222.30');
    expect(clientAddressOf(request('192.168.222.30', { ...forwarded, 'x-proxy-secret': 'guess' }), SECRET)).toBe(
      '192.168.222.30',
    );
    expect(clientAddressOf(request('127.0.0.1', forwarded), SECRET)).toBe('127.0.0.1');
  });
});
