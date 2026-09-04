import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  DoctorProfile,
  DoctorProfileSchema,
} from '@modules/doctors/schemas/doctor-profile.schema';
import { User, UserSchema } from '@modules/users/schemas/user.schema';
import { InvitationAcceptanceController } from './invitation-acceptance.controller';
import { OrgAdminController } from './org-admin.controller';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import {
  OrganizationInvitation,
  OrganizationInvitationSchema,
} from './schemas/organization-invitation.schema';
import {
  Organization,
  OrganizationSchema,
} from './schemas/organization.schema';
import { SuperAdminOrganizationsController } from './super-admin-organizations.controller';
import { SuperAdminOrganizationsService } from './super-admin-organizations.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Organization.name, schema: OrganizationSchema },
      { name: OrganizationInvitation.name, schema: OrganizationInvitationSchema },
      { name: DoctorProfile.name, schema: DoctorProfileSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [
    OrganizationsController,
    SuperAdminOrganizationsController,
    OrgAdminController,
    InvitationAcceptanceController,
  ],
  providers: [OrganizationsService, SuperAdminOrganizationsService],
  exports: [OrganizationsService, MongooseModule],
})
export class OrganizationsModule {}
