import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { DoctorsModule } from '@modules/doctors/doctors.module';
import { OrganizationsModule } from '@modules/organizations/organizations.module';
import { UsersModule } from '@modules/users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import {
  RefreshToken,
  RefreshTokenSchema,
} from './schemas/refresh-token.schema';
import {
  VerificationToken,
  VerificationTokenSchema,
} from './schemas/verification-token.schema';
import { OtpService } from './services/otp.service';
import { PhoneService } from './services/phone.service';
import { TokensService } from './services/tokens.service';

@Module({
  imports: [
    ConfigModule,
    JwtModule.register({}), // secrets fournis par TokensService au cas par cas
    MongooseModule.forFeature([
      { name: RefreshToken.name, schema: RefreshTokenSchema },
      { name: VerificationToken.name, schema: VerificationTokenSchema },
    ]),
    UsersModule,
    OrganizationsModule,
    DoctorsModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, OtpService, TokensService, PhoneService],
  exports: [AuthService, TokensService],
})
export class AuthModule {}
