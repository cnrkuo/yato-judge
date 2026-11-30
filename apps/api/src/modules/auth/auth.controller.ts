import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '@yato/contract';
import { type Actor, isLoggedIn } from '../../common/actor.js';
import { BearerToken, ClientAddress, CurrentActor } from '../../common/auth.guard.js';
import { OK } from '../../common/orpc.js';
import { AuthService } from './auth.service.js';

const os = implement(contract.auth);

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Implement(contract.auth)
  routes(@CurrentActor() actor: Actor, @BearerToken() token: string | undefined, @ClientAddress() address: string) {
    return {
      register: os.register.handler(({ input }) => this.auth.register(input, address)),
      login: os.login.handler(({ input }) => this.auth.login(input, address)),
      logout: os.logout.handler(async () => {
        await this.auth.logout(token);
        return OK;
      }),
      me: os.me.handler(() => (isLoggedIn(actor) ? actor : null)),
    };
  }
}
