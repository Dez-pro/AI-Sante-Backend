import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { getRequestContext } from '../context/request-context';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Guard global JWT — applique sur toutes les routes sauf @Public().
 * Lorsque le token est valide, enrichit le RequestContext avec userId/orgId/role.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    return super.canActivate(context);
  }

  handleRequest<TUser = any>(err: unknown, user: TUser, info: unknown): TUser {
    if (err || !user) {
      // Différencier "token expiré" du reste pour que le front déclenche
      // proprement le refresh single-flight côté apiClient.
      const tokenExpired =
        typeof info === 'object' &&
        info !== null &&
        (info as { name?: string }).name === 'TokenExpiredError';

      throw new UnauthorizedException({
        code: tokenExpired ? 'token_expired' : 'unauthorized',
        message: tokenExpired
          ? 'Votre session a expiré. Reconnectez-vous.'
          : 'Authentification requise.',
      });
    }
    // Enrichit le RequestContext avec les infos du JWT
    const ctx = getRequestContext();
    if (ctx) {
      const u = user as unknown as {
        userId: string;
        organizationId: string;
        role: string;
      };
      ctx.userId = u.userId;
      ctx.organizationId = u.organizationId;
      ctx.role = u.role;
    }
    return user;
  }
}
