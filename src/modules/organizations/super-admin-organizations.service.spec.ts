import { Types } from 'mongoose';
import { OrganizationType, UserRole } from '@common/enums/role.enum';
import {
  OrganizationInvitationStatus,
} from './schemas/organization-invitation.schema';
import { SuperAdminOrganizationsService } from './super-admin-organizations.service';

const makeService = (overrides: Record<string, any> = {}): SuperAdminOrganizationsService => {
  const orgModel = overrides.orgModel ?? {};
  const userModel = overrides.userModel ?? {};
  const invitationModel = overrides.invitationModel ?? {};
  const doctorProfileModel = overrides.doctorProfileModel ?? {};
  const connection = overrides.connection ?? {
    startSession: jest.fn().mockResolvedValue({
      withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()),
      endSession: jest.fn(),
    }),
  };
  return new SuperAdminOrganizationsService(
    orgModel as any,
    userModel as any,
    invitationModel as any,
    doctorProfileModel as any,
    connection as any,
    (overrides.audit ?? { log: jest.fn() }) as any,
    (overrides.notifications ?? { send: jest.fn() }) as any,
    (overrides.config ?? { get: jest.fn() }) as any,
  );
};

describe('SuperAdminOrganizationsService', () => {
  it('generates strong temporary passwords', () => {
    const service = makeService();

    for (let i = 0; i < 10; i++) {
      const password = (service as any).generateTempPassword();

      expect(password).toHaveLength(16);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[0-9]/);
      expect(password).toMatch(/[!@#$%^&*\-_+=]/);
    }
  });

  it('migrates the doctor profile when accepting an organization invitation', async () => {
    const previousOrgId = new Types.ObjectId();
    const organizationId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const session = {
      withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()),
      endSession: jest.fn(),
    };
    const invitation = {
      _id: new Types.ObjectId(),
      organizationId,
      status: OrganizationInvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 60_000),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const user = {
      _id: userId,
      organizationId: previousOrgId,
      role: UserRole.MEDECIN,
      firstName: 'Awa',
      lastName: 'Kone',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const previousOrg = {
      type: OrganizationType.PERSONAL,
      isActive: true,
      save: jest.fn().mockResolvedValue(undefined),
    };
    const organization = {
      _id: organizationId,
      ownerId: null,
      name: 'Clinic',
    };
    const orgModel = {
      findById: jest.fn()
        .mockReturnValueOnce({
          session: jest.fn().mockResolvedValue(previousOrg),
        })
        .mockResolvedValueOnce(organization),
    };
    const userModel = {
      findById: jest.fn().mockResolvedValue(user),
    };
    const invitationModel = {
      findOne: jest.fn().mockResolvedValue(invitation),
    };
    const doctorProfileModel = {
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = makeService({
      orgModel,
      userModel,
      invitationModel,
      doctorProfileModel,
      connection: {
        startSession: jest.fn().mockResolvedValue(session),
      },
      audit,
    });

    await service.acceptInvitation('clear-token', userId);

    expect(user.organizationId).toBe(organizationId);
    expect(user.save).toHaveBeenCalledWith({ session });
    expect(doctorProfileModel.updateOne).toHaveBeenCalledWith(
      { userId },
      { organizationId },
      { session },
    );
    expect(invitation.status).toBe(OrganizationInvitationStatus.ACCEPTED);
    expect(previousOrg.isActive).toBe(false);
    expect(previousOrg.save).toHaveBeenCalledWith({ session });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'organization.invitation.accept',
        payload: expect.objectContaining({
          previousOrgId,
          migratedDoctorProfile: true,
          disabledPreviousPersonalOrg: true,
        }),
      }),
    );
  });
});
