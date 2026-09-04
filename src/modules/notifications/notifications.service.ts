import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Notification,
  NotificationChannel,
  NotificationDocument,
  NotificationSeverity,
} from './schemas/notification.schema';

export interface CreateNotificationInput {
  userId: Types.ObjectId | string;
  type: string;
  severity?: NotificationSeverity;
  channels?: NotificationChannel[];
  title: { fr: string; en?: string };
  body: { fr: string; en?: string };
  data?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectModel(Notification.name)
    private readonly model: Model<NotificationDocument>,
  ) {}

  /**
   * Crée et "envoie" une notification.
   * V1 : in-app uniquement (stockée en DB). V2 : envoi réel SMS/email/push.
   */
  async send(input: CreateNotificationInput): Promise<NotificationDocument> {
    const channels = input.channels ?? [NotificationChannel.IN_APP];
    const notification = await this.model.create({
      userId: new Types.ObjectId(String(input.userId)),
      type: input.type,
      severity: input.severity ?? NotificationSeverity.INFO,
      channels,
      title: input.title,
      body: input.body,
      data: input.data ?? {},
      deliveredVia: [NotificationChannel.IN_APP], // V1 in-app uniquement
    });

    // Log informatif (les vrais envois SMS/email/push viendront en V2)
    if (channels.includes(NotificationChannel.SMS)) {
      this.logger.warn(
        `[SMS STUB] À envoyer : userId=${input.userId} type=${input.type} title="${input.title.fr}"`,
      );
    }
    if (channels.includes(NotificationChannel.EMAIL)) {
      this.logger.warn(
        `[EMAIL STUB] À envoyer : userId=${input.userId} type=${input.type} title="${input.title.fr}"`,
      );
    }
    if (channels.includes(NotificationChannel.PUSH)) {
      this.logger.warn(
        `[PUSH STUB] À envoyer : userId=${input.userId} type=${input.type} title="${input.title.fr}"`,
      );
    }
    return notification;
  }

  async list(
    userId: Types.ObjectId | string,
    options: { unreadOnly?: boolean; limit?: number } = {},
  ): Promise<NotificationDocument[]> {
    const filter: any = { userId };
    if (options.unreadOnly) filter.readAt = null;
    return this.model
      .find(filter)
      .sort({ sentAt: -1 })
      .limit(options.limit ?? 50)
      .exec();
  }

  async countUnread(userId: Types.ObjectId | string): Promise<number> {
    return this.model.countDocuments({ userId, readAt: null });
  }

  async markRead(id: string, userId: Types.ObjectId | string): Promise<void> {
    await this.model.updateOne(
      { _id: id, userId, readAt: null },
      { readAt: new Date() },
    );
  }

  /**
   * Cherche une notification existante par type + data partielle, dans une fenêtre temporelle.
   * Utile pour les anti-spam transverses (ex: ne pas re-notifier le médecin sur la même inactivité < 7j).
   */
  async findRecentByCriteria(criteria: {
    userId: Types.ObjectId | string;
    type: string;
    dataMatch?: Record<string, unknown>;
    sinceMs: number;
  }): Promise<NotificationDocument | null> {
    const filter: any = {
      userId: criteria.userId,
      type: criteria.type,
      sentAt: { $gte: new Date(Date.now() - criteria.sinceMs) },
    };
    if (criteria.dataMatch) {
      for (const [k, v] of Object.entries(criteria.dataMatch)) {
        filter[`data.${k}`] = v;
      }
    }
    return this.model.findOne(filter).lean().exec() as any;
  }

  async markAllRead(userId: Types.ObjectId | string): Promise<void> {
    await this.model.updateMany(
      { userId, readAt: null },
      { readAt: new Date() },
    );
  }
}
