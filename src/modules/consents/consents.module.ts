import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ConsentsController } from './consents.controller';
import { ConsentsService } from './consents.service';
import {
  DataSharingConsent,
  DataSharingConsentSchema,
} from './schemas/data-sharing-consent.schema';

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DataSharingConsent.name, schema: DataSharingConsentSchema },
    ]),
  ],
  controllers: [ConsentsController],
  providers: [ConsentsService],
  exports: [ConsentsService],
})
export class ConsentsModule {}
