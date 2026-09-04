import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  RehabSession,
  RehabSessionSchema,
} from '@modules/rehab/schemas/rehab-session.schema';
import { User, UserSchema } from '@modules/users/schemas/user.schema';
import { UsersModule } from '@modules/users/users.module';
import { CoachController } from './coach.controller';
import { CoachService } from './coach.service';
import { CoachMessage, CoachMessageSchema } from './schemas/coach-message.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CoachMessage.name, schema: CoachMessageSchema },
      { name: RehabSession.name, schema: RehabSessionSchema },
      { name: User.name, schema: UserSchema },
    ]),
    UsersModule,
  ],
  controllers: [CoachController],
  providers: [CoachService],
  exports: [CoachService],
})
export class CoachModule {}
