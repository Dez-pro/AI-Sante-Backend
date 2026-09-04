import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  AuthenticatedUser,
} from '@common/decorators/current-user.decorator';
import { OrganizationType } from '@common/enums/role.enum';
import { OrganizationsService } from './organizations.service';

@ApiTags('Organizations')
@ApiBearerAuth('bearerAuth')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @Get('me')
  @ApiOperation({
    summary: 'Mon organisation courante (utile uniquement si non-personal).',
  })
  async me(@CurrentUser() user: AuthenticatedUser) {
    const org = await this.orgs.findById(user.organizationId);
    if (!org) throw new NotFoundException('Organisation introuvable.');

    // Pour les utilisateurs en organisation personnelle, on ne renvoie rien d'utile.
    if (org.type === OrganizationType.PERSONAL) {
      throw new ForbiddenException({
        code: 'no_visible_organization',
        message:
          "Vous êtes en organisation personnelle. Aucune organisation à afficher.",
      });
    }

    return {
      id: org._id,
      type: org.type,
      name: org.name,
      slug: org.slug,
      country: org.country,
      city: org.city,
      plan: org.plan,
      settings: org.settings,
      isActive: org.isActive,
    };
  }
}
