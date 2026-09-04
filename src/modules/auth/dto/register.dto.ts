import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { UserRole } from '@common/enums/role.enum';

export class RegisterDto {
  @ApiProperty({ example: 'Cedrick' })
  @IsString()
  @Length(1, 100)
  firstName!: string;

  @ApiProperty({ example: 'Kone' })
  @IsString()
  @Length(1, 100)
  lastName!: string;

  @ApiProperty({ example: 'BJ', description: 'Code pays ISO 3166-1 alpha-2' })
  @IsString()
  @Length(2, 2)
  @Matches(/^[A-Z]{2}$/, { message: 'country must be ISO 3166-1 alpha-2 (uppercase)' })
  country!: string;

  @ApiProperty({ example: 'Cotonou' })
  @IsString()
  @Length(1, 100)
  city!: string;

  @ApiProperty({ example: '+229', description: 'Indicatif téléphonique' })
  @IsString()
  @Matches(/^\+\d{1,4}$/, { message: 'phoneCountryCode must be in format +XX' })
  phoneCountryCode!: string;

  @ApiProperty({ example: '12345678', description: 'Numéro local (sans indicatif)' })
  @IsString()
  @Matches(/^\d{6,15}$/, { message: 'phone must be 6-15 digits' })
  phone!: string;

  @ApiPropertyOptional({ example: 'cedrick@example.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({
    example: 'MotDePasse2026!',
    description:
      'Min 10 chars, au moins 1 majuscule, 1 minuscule, 1 chiffre, 1 caractère spécial',
  })
  @IsString()
  @Length(10, 128)
  @Matches(/[a-z]/, { message: 'password must contain a lowercase letter' })
  @Matches(/[A-Z]/, { message: 'password must contain an uppercase letter' })
  @Matches(/[0-9]/, { message: 'password must contain a digit' })
  @Matches(/[^a-zA-Z0-9]/, { message: 'password must contain a special character' })
  password!: string;

  @ApiProperty({ enum: [UserRole.PATIENT, UserRole.MEDECIN] })
  @IsEnum([UserRole.PATIENT, UserRole.MEDECIN] as UserRole[], {
    message: 'role must be patient or medecin',
  })
  role!: UserRole.PATIENT | UserRole.MEDECIN;

  @ApiPropertyOptional({ default: 'fr' })
  @IsOptional()
  @IsString()
  preferredLanguage?: string;
}
