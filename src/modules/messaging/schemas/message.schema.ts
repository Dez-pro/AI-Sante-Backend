import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopePlugin } from '@common/mongoose/tenant-scope.plugin';

export type MessageDocument = HydratedDocument<Message>;

export enum MessageType {
  TEXT = 'text',
  VOICE = 'voice',
}

export enum MessageTranscriptionStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

@Schema({ _id: false })
class MessageAttachment {
  @Prop({ required: true }) storageKey!: string;
  @Prop({ required: true }) fileName!: string;
  @Prop({ required: true }) mimeType!: string;
  @Prop({ required: true }) size!: number;
}
const MessageAttachmentSchema = SchemaFactory.createForClass(MessageAttachment);

@Schema({ _id: false })
class VoiceMessage {
  @Prop({ required: true }) storageKey!: string;
  @Prop({ required: true }) fileName!: string;
  @Prop({ required: true }) mimeType!: string;
  @Prop({ required: true }) size!: number;
  @Prop({ default: 0 }) durationSeconds!: number;
}
const VoiceMessageSchema = SchemaFactory.createForClass(VoiceMessage);

@Schema({ _id: false })
class MessageTranscription {
  @Prop({
    type: String,
    enum: MessageTranscriptionStatus,
    required: true,
  })
  status!: MessageTranscriptionStatus;

  @Prop({ type: String, default: null }) text?: string | null;
  @Prop({ type: String, default: null }) language?: string | null;
  @Prop({ type: String, default: null }) provider?: string | null;
  @Prop({ type: String, default: null }) model?: string | null;
  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  requestedBy?: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) requestedAt?: Date | null;
  @Prop({ type: Date, default: null }) completedAt?: Date | null;
  @Prop({ type: String, default: null }) errorCode?: string | null;
}
const MessageTranscriptionSchema =
  SchemaFactory.createForClass(MessageTranscription);

@Schema({ collection: 'messages', timestamps: { createdAt: 'sentAt', updatedAt: false } })
export class Message {
  @Prop({ type: Types.ObjectId, ref: 'MessageThread', required: true, index: true })
  threadId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  senderId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: String, enum: MessageType, default: MessageType.TEXT, index: true })
  type!: MessageType;

  @Prop({ default: '' })
  content!: string;

  @Prop({ type: [MessageAttachmentSchema], default: [] })
  attachments!: MessageAttachment[];

  @Prop({ type: VoiceMessageSchema, default: null })
  voice?: VoiceMessage | null;

  @Prop({ type: MessageTranscriptionSchema, default: null })
  transcription?: MessageTranscription | null;

  /** Map userId → date de lecture. */
  @Prop({ type: Object, default: {} })
  readBy!: Record<string, Date>;

  @Prop({ type: Date, default: null })
  deletedAt?: Date | null;

  @Prop({ type: Date, default: null })
  editedAt?: Date | null;
}

export const MessageSchema = SchemaFactory.createForClass(Message);
MessageSchema.index({ threadId: 1, sentAt: -1 });

MessageSchema.plugin(tenantScopePlugin);
