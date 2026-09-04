import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { OrganizationType } from '@common/enums/role.enum';

export class CreateOrganizationDto {
  @ApiProperty({
    enum: [
      OrganizationType.CLINIC,
      OrganizationType.NGO,
      OrganizationType.HOSPITAL,
    ],
  })
  @IsEnum([
    OrganizationType.CLINIC,
    OrganizationType.NGO,
    OrganizationType.HOSPITAL,
  ] as OrganizationType[])
  type!:
    | OrganizationType.CLINIC
    | OrganizationType.NGO
    | OrganizationType.HOSPITAL;

  @ApiProperty()
  @IsString()
  @Length(2, 200)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9-]{2,60}$/, {
    message: 'slug doit contenir uniquement lettres minuscules, chiffres et tirets',
  })
  slug?: string;

  @ApiProperty({ example: 'BJ' })
  @IsString()
  @Length(2, 2)
  @Matches(/^[A-Z]{2}$/)
  country!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 100)
  city!: string;

  @ApiProperty({ description: 'Code plan SaaS à appliquer (centre / pro_medecin / ...)' })
  @IsString()
  plan!: string;

  // Admin créé en même temps
  @ApiProperty()
  @IsString()
  @Length(1, 100)
  adminFirstName!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 100)
  adminLastName!: string;

  @ApiProperty({ example: '+22912345678' })
  @IsString()
  @Matches(/^\+\d{6,16}$/)
  adminPhoneE164!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  adminEmail?: string;
}

export class UpdateOrganizationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  plan?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SuspendOrganizationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}

export class CreateInvitationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  targetEmail?: string;

  @ApiPropertyOptional({ example: '+22912345678' })
  @IsOptional()
  @IsString()
  @Matches(/^\+\d{6,16}$/)
  targetPhoneE164?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  message?: string;
}

export class AcceptInvitationDto {
  @ApiProperty()
  @IsString()
  @Length(20, 200)
  token!: string;
}
