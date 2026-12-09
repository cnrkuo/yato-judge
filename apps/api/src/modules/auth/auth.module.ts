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
    // A factory: AuthLimits takes the store by its interface, which Nest cannot resolve.
    {
      provide: AuthLimits,
      useFactory: (store: RateLimitRepository) => new AuthLimits(store),
      inject: [RateLimitRepository],
    },
  ],
  exports: [AuthService, AuthLimits, IpGate],
})
export class AuthModule {}
