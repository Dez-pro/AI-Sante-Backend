import { ExecutionContext, Injectable } from '@nestjs/common';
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
      throw err || new Error('Unauthorized');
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
