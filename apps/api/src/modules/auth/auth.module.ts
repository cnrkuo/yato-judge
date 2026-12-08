import { Global, Module } from '@nestjs/common';
import { RateLimiter } from '../../common/rate-limiter.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { ACCOUNT_LIMITER, AuthLimits } from './auth-limits.js';
import { IpGate } from './ip-gate.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthLimits,
    IpGate,
    // Factories, so Nest does not try to inject the RateLimiter's options.
    { provide: RateLimiter, useFactory: () => new RateLimiter() },
    { provide: ACCOUNT_LIMITER, useFactory: () => new RateLimiter() },
  ],
  exports: [AuthService, AuthLimits, IpGate],
})
export class AuthModule {}
