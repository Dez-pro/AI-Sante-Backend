import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Public } from '@common/decorators/public.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { AuthService } from './auth.service';
import { LoginDto, RefreshDto, ResendOtpDto, VerifyPhoneDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import {
  VerificationChannel,
  VerificationPurpose,
} from './schemas/verification-token.schema';
import { OtpService } from './services/otp.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
  ) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Inscription patient ou médecin.' })
  async register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @Post('verify-phone')
  @ApiOperation({ summary: 'Vérification OTP SMS, retourne tokens.' })
  async verifyPhone(@Body() dto: VerifyPhoneDto, @Req() req: Request) {
    return this.auth.verifyPhone(dto.phoneE164, dto.code, this.deviceFromReq(req));
  }

  @Public()
  @Post('resend-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Renvoi d’un nouvel OTP.' })
  async resendOtp(@Body() dto: ResendOtpDto) {
    const purpose = dto.purpose as VerificationPurpose;
    const result = await this.otp.generateAndSend(
      dto.phoneE164,
      purpose,
      VerificationChannel.SMS,
    );
    return { sent: true, expiresAt: result.expiresAt, devOtp: result.devOtp };
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Connexion par téléphone (E.164) ou email.' })
  async login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto.identifier, dto.password, {
      ...this.deviceFromReq(req),
      deviceId: dto.deviceId,
    });
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotation du refresh token.' })
  async refresh(@Body() dto: RefreshDto, @Req() req: Request) {
    return this.auth.refresh(dto.refreshToken, this.deviceFromReq(req));
  }

  @Post('logout')
  @ApiBearerAuth('bearerAuth')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Révoque le refresh token courant.' })
  async logout(@Body() dto: RefreshDto) {
    await this.auth.logout(dto.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth('bearerAuth')
  @ApiOperation({ summary: 'Profil + redirection cible.' })
  async me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user.userId);
  }

  private deviceFromReq(req: Request) {
    return {
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    };
  }
}
