import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    example: '+22912345678',
    description: 'Téléphone E.164 ou email',
  })
  @IsString()
  @Length(3, 200)
  identifier!: string;

  @ApiProperty({ example: 'MotDePasse2026!' })
  @IsString()
  @Length(1, 200)
  password!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  deviceId?: string;
}

export class VerifyPhoneDto {
  @ApiProperty({ example: '+22912345678' })
  @IsString()
  phoneE164!: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(4, 8)
  code!: string;
}

export class ResendOtpDto {
  @ApiProperty({ example: '+22912345678' })
  @IsString()
  phoneE164!: string;

  @ApiProperty({
    example: 'phone_verification',
    enum: ['phone_verification', 'password_reset', '2fa_login'],
  })
  @IsString()
  purpose!: 'phone_verification' | 'password_reset' | '2fa_login';
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  refreshToken!: string;
}
