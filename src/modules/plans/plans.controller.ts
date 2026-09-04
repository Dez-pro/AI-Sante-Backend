import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@common/decorators/public.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { PlansService } from './plans.service';

@ApiTags('Plans')
@Controller()
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Public()
  @Get('plans')
  @ApiOperation({ summary: 'Catalogue public des plans SaaS.' })
  listPlans() {
    return this.plans.listActive();
  }

  @Get('organizations/me/plan')
  @ApiBearerAuth('bearerAuth')
  @ApiOperation({ summary: 'Plan SaaS de mon organisation courante.' })
  myPlan(@CurrentUser() user: AuthenticatedUser) {
    return this.plans.getOrgPlan(user.organizationId);
  }
}
