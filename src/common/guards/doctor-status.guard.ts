import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DoctorStatus, UserRole } from '../enums/role.enum';

export const DOCTOR_STATUS_KEY = 'doctorStatus';

/**
 * Restreint l'accès à une route aux médecins dont le statut est dans la liste.
 * @example @RequireDoctorStatus(DoctorStatus.VERIFIED)
 */
export const RequireDoctorStatus = (...statuses: DoctorStatus[]) =>
  SetMetadata(DOCTOR_STATUS_KEY, statuses);

@Injectable()
export class DoctorStatusGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<DoctorStatus[]>(
      DOCTOR_STATUS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const { user } = context.switchToHttp().getRequest();
    if (!user) return false;

    // Pour les rôles non-médecin, ce guard n'a pas de sens : on laisse passer.
    if (user.role !== UserRole.MEDECIN) return true;

    if (!user.doctorStatus || !required.includes(user.doctorStatus)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'doctor_status_required',
        message:
          'Votre profil professionnel doit être validé pour accéder à cette ressource.',
      });
    }
    return true;
  }
}
