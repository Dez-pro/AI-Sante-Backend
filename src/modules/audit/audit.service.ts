import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { getRequestContext } from '@common/context/request-context';
import { AuditLog, AuditLogDocument } from './schemas/audit-log.schema';

export interface AuditLogInput {
  action: string;
  actorId?: string | Types.ObjectId | null;
  actorRole?: string;
  organizationId?: string | Types.ObjectId | null;
  targetType?: string;
  targetId?: string | Types.ObjectId;
  payload?: Record<string, unknown>;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'newPassword',
  'oldPassword',
  'token',
  'refreshToken',
  'accessToken',
  'codeHash',
  'code',
  'twoFactorSecret',
  'mongoUri',
]);

/**
 * Service d'audit — enregistre toute action sensible.
 * Redacte automatiquement les champs sensibles du payload.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectModel(AuditLog.name) private readonly auditModel: Model<AuditLogDocument>,
  ) {}

  async log(input: AuditLogInput): Promise<void> {
    try {
      const ctx = getRequestContext();
      await this.auditModel.create({
        action: input.action,
        actorId: this.toObjectId(input.actorId ?? ctx?.userId),
        actorRole: input.actorRole ?? ctx?.role ?? 'unknown',
        organizationId: this.toObjectId(input.organizationId ?? ctx?.organizationId),
        targetType: input.targetType,
        targetId: this.toObjectId(input.targetId),
        payload: input.payload ? this.redact(input.payload) : undefined,
        ipAddress: ctx?.ipAddress,
        userAgent: ctx?.userAgent,
        requestId: ctx?.requestId,
      });
    } catch (err) {
      // On ne fait jamais échouer la requête métier à cause d'un échec d'audit.
      this.logger.error(
        `Failed to write audit log for action=${input.action}`,
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  private toObjectId(value: unknown): Types.ObjectId | undefined {
    if (!value) return undefined;
    if (value instanceof Types.ObjectId) return value;
    if (typeof value === 'string' && Types.ObjectId.isValid(value)) {
      return new Types.ObjectId(value);
    }
    return undefined;
  }

  private redact(payload: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        out[k] = this.redact(v as Record<string, unknown>);
      } else {
        out[k] = v;
      }
    }
    return out;
  }
}
