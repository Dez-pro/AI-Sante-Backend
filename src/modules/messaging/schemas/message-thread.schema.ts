import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopePlugin } from '@common/mongoose/tenant-scope.plugin';

export type MessageThreadDocument = HydratedDocument<MessageThread>;

@Schema({ collection: 'messageThreads', timestamps: true })
export class MessageThread {
  /** Participants — exactement 2 en V1 (patient + médecin). Ordonné pour unicité. */
  @Prop({ type: [Types.ObjectId], ref: 'User', required: true })
  participantIds!: Types.ObjectId[];

  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Date, default: () => new Date(), index: true })
  lastMessageAt!: Date;

  @Prop({ type: String, default: '' })
  lastMessagePreview!: string;

  /** Compteur de non-lus par utilisateur. */
  @Prop({ type: Object, default: {} })
  unreadCount!: Record<string, number>;

  @Prop({ default: false })
  isArchived!: boolean;
}

export const MessageThreadSchema = SchemaFactory.createForClass(MessageThread);
MessageThreadSchema.index({ participantIds: 1, lastMessageAt: -1 });

MessageThreadSchema.plugin(tenantScopePlugin);
