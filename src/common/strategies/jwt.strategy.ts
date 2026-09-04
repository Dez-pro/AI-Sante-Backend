import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

export interface JwtPayload {
  sub: string; // userId
  role: string;
  organizationId: string;
  doctorStatus?: string;
  phoneE164: string;
  email?: string;
  iat?: number;
  exp?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(config: ConfigService) {
    const secret = config.get<string>('jwt.accessSecret');
    if (!secret) {
      throw new Error('jwt.accessSecret is required');
    }
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  async validate(payload: JwtPayload) {
    if (!payload?.sub) {
      throw new UnauthorizedException({
        code: 'invalid_token',
        message: 'Token invalide.',
      });
    }
    return {
      userId: payload.sub,
      role: payload.role,
      organizationId: payload.organizationId,
      doctorStatus: payload.doctorStatus,
      phoneE164: payload.phoneE164,
      email: payload.email,
    };
  }
}
