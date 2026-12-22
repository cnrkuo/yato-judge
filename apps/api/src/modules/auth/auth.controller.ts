import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '@yato/contract';
import { type Actor, isLoggedIn } from '../../common/actor.js';
import { BearerToken, ClientAddress, CurrentActor, UserAgent } from '../../common/auth.guard.js';
import { OK } from '../../common/orpc.js';
import { AuthService } from './auth.service.js';

const os = implement(contract.auth);

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Implement(contract.auth)
  routes(
    @CurrentActor() actor: Actor,
    @BearerToken() token: string | undefined,
    @ClientAddress() address: string,
    @UserAgent() userAgent: string | undefined,
  ) {
    return {
      register: os.register.handler(({ input }) => this.auth.register(input, address, userAgent)),
      login: os.login.handler(({ input }) => this.auth.login(input, address, userAgent)),
      logout: os.logout.handler(async () => {
        await this.auth.logout(token);
        return OK;
      }),
      me: os.me.handler(() => (isLoggedIn(actor) ? actor : null)),
      listSessions: os.listSessions.handler(() => this.auth.listSessions(actor, token)),
      endSession: os.endSession.handler(async ({ input }) => {
        await this.auth.endSession(actor, input.id);
        return OK;
      }),
      endAllSessions: os.endAllSessions.handler(async () => {
        await this.auth.endAllSessions(actor);
        return OK;
      }),
    };
  }
}
