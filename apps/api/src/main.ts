import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { limitRequestBodies } from './common/body-limit.js';
import { TRUSTED_PROXIES } from './common/client-address.js';
import { config } from './config.js';

const MiB = 1024 * 1024;

async function bootstrap() {
  const adapter = new FastifyAdapter({
    // Outlive the idle timeout of HTTP clients (the web server, judges) so a
    // pooled connection is never closed underneath a request in flight.
    keepAliveTimeout: 65_000,
    // `request.ip` is the client the web server forwards in X-Forwarded-For,
    // believed only from a loopback or private address like its own.
    trustProxy: TRUSTED_PROXIES,
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, { bodyParser: false });
  const fastify = app.getHttpAdapter().getInstance();

  // oRPC reads and parses request bodies itself (JSON and multipart
  // uploads), so Fastify must leave the stream untouched for every type.
  fastify.removeAllContentTypeParsers();
  fastify.addContentTypeParser('*', (_request, _payload, done) => done(null, undefined));

  // Bodies are buffered in memory, so each is held to its procedure's limit
  // before any handler (or its authorization check) runs. 2 MiB covers every
  // procedure but the uploads (the largest, a statement, is at most 200 000
  // characters); a judge's report grows with the number of testcases.
  limitRequestBodies(fastify, {
    defaultBytes: 2 * MiB,
    uploadBytes: config.maxUploadBytes,
    judgeReportBytes: 16 * MiB,
  });

  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
  new Logger('Bootstrap').log(`API listening on http://${config.host}:${config.port}`);
}

void bootstrap();
