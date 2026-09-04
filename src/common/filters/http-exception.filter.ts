import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { getRequestContext } from '../context/request-context';

interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: Array<{ field?: string; code: string; message?: string }>;
  requestId?: string;
  path?: string;
  timestamp?: string;
}

/**
 * Filtre global d'exceptions — homogénéise les réponses d'erreur.
 * Format conforme au schéma OpenAPI `ApiError`.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const requestCtx = getRequestContext();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'internal_server_error';
    let message = 'Une erreur interne est survenue.';
    let details: ApiErrorBody['details'];

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
        code = this.codeFromStatus(status);
      } else if (typeof res === 'object' && res !== null) {
        const obj = res as Record<string, unknown>;
        message = (obj.message as string) ?? message;
        code = (obj.code as string) ?? this.codeFromStatus(status);
        // class-validator returns message as string[]
        if (Array.isArray(obj.message)) {
          details = (obj.message as string[]).map((m) => ({
            code: 'validation_error',
            message: m,
          }));
          message = 'Validation des champs échouée.';
          code = 'validation_error';
        }
        if (obj.details) details = obj.details as ApiErrorBody['details'];
      }
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
      // Erreurs réseau Mongo → message clair pour l'utilisateur
      const errName = exception.constructor?.name ?? '';
      if (
        errName === 'MongoNetworkTimeoutError' ||
        errName === 'MongoServerSelectionError' ||
        errName === 'MongoNetworkError'
      ) {
        status = HttpStatus.SERVICE_UNAVAILABLE;
        code = 'database_unavailable';
        message =
          'La base de données est temporairement indisponible. Réessayez dans quelques instants.';
      }
    }

    const body: ApiErrorBody = {
      statusCode: status,
      code,
      message,
      ...(details ? { details } : {}),
      requestId: requestCtx?.requestId,
      path: request.url,
      timestamp: new Date().toISOString(),
    };

    if (status >= 500) {
      this.logger.error(
        `[${requestCtx?.requestId}] ${request.method} ${request.url} → ${status} ${code}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(status).json(body);
  }

  private codeFromStatus(status: number): string {
    switch (status) {
      case 400: return 'bad_request';
      case 401: return 'unauthorized';
      case 403: return 'forbidden';
      case 404: return 'not_found';
      case 409: return 'conflict';
      case 410: return 'gone';
      case 423: return 'locked';
      case 429: return 'too_many_requests';
      default: return 'error';
    }
  }
}
