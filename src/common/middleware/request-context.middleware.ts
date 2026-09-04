import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { runWithRequestContext } from '../context/request-context';

/**
 * Initialise un RequestContext pour chaque requête HTTP entrante.
 * Le contexte est enrichi plus tard par JwtAuthGuard (userId, organizationId).
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const requestId =
      (req.headers['x-request-id'] as string | undefined) ?? randomUUID();
    res.setHeader('x-request-id', requestId);

    runWithRequestContext(
      {
        requestId,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        locale:
          (req.headers['accept-language'] as string | undefined)?.split(',')[0],
      },
      () => next(),
    );
  }
}
