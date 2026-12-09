import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthLimits } from './auth-limits.js';
import { IpGate } from './ip-gate.js';
import { RateLimitRepository } from './rate-limit.repository.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    IpGate,
    // A factory, so Nest does not try to inject the clock.
    {
      provide: AuthLimits,
      useFactory: (store: RateLimitRepository) => new AuthLimits(store),
      inject: [RateLimitRepository],
    },
  ],
  exports: [AuthService, AuthLimits, IpGate],
})
export class AuthModule {}
