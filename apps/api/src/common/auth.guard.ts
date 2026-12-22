import { type CanActivate, createParamDecorator, type ExecutionContext, Injectable } from '@nestjs/common';
import type { NodeRequest } from '@nestjs/platform-node';
import { AuthService } from '../modules/auth/auth.service.js';
import { type Actor, GUEST } from './actor.js';
import { clientAddressOf } from './client-address.js';

type AuthedRequest = NodeRequest & { actor?: Actor; bearerToken?: string };

export function bearerTokenOf(request: NodeRequest): string | undefined {
  const header = request.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7).trim() || undefined : undefined;
}

function userAgentOf(request: NodeRequest): string | undefined {
  return request.headers['user-agent'];
}

/**
 * Global guard that resolves the bearer token into an {@link Actor}.
 * It never rejects: guests are valid actors and each service method decides
 * what a given actor may do.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    request.bearerToken = bearerTokenOf(request);
    request.actor = await this.auth.resolve(request.bearerToken, clientAddressOf(request), userAgentOf(request));
    return true;
  }
}

export const CurrentActor = createParamDecorator((_: unknown, context: ExecutionContext): Actor => {
  return context.switchToHttp().getRequest<AuthedRequest>().actor ?? GUEST;
});

/**
 * Injects the client's address: the one the web server forwards when the
 * request comes through it (see `clientAddressOf`), else the peer's own.
 */
export const ClientAddress = createParamDecorator((_: unknown, context: ExecutionContext): string => {
  return clientAddressOf(context.switchToHttp().getRequest<NodeRequest>());
});

/** Injects the request's `User-Agent` header: whatever the client chose to send. */
export const UserAgent = createParamDecorator((_: unknown, context: ExecutionContext): string | undefined => {
  return userAgentOf(context.switchToHttp().getRequest<NodeRequest>());
});

export const BearerToken = createParamDecorator((_: unknown, context: ExecutionContext): string | undefined => {
  return context.switchToHttp().getRequest<AuthedRequest>().bearerToken;
});
