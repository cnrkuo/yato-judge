import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '@yato/contract';
import type { Actor } from '../../common/actor.js';
import { BearerToken, CurrentActor } from '../../common/auth.guard.js';
import { OK } from '../../common/orpc.js';
import { UserService } from './user.service.js';

const os = implement(contract.user);

@Controller()
export class UserController {
  constructor(private readonly users: UserService) {}

  @Implement(contract.user)
  routes(@CurrentActor() actor: Actor, @BearerToken() token: string | undefined) {
    return {
      get: os.get.handler(({ input }) => this.users.getProfile(actor, input.username)),
      updateProfile: os.updateProfile.handler(({ input }) => this.users.updateProfile(actor, input)),
      changePassword: os.changePassword.handler(async ({ input }) => {
        // A logged-in actor came with a token; without one the service refuses them.
        await this.users.changePassword(actor, input.oldPassword, input.newPassword, token ?? '');
        return OK;
      }),
    };
  }
}
