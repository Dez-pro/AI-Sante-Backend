import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { OrganizationType } from '@common/enums/role.enum';
import { Organization, OrganizationDocument } from './schemas/organization.schema';

export interface CreatePersonalOrganizationInput {
  firstName: string;
  lastName: string;
  country: string;
  city: string;
  preferredLanguage?: string;
}

@Injectable()
export class OrganizationsService {
  constructor(
    @InjectModel(Organization.name)
    private readonly orgModel: Model<OrganizationDocument>,
  ) {}

  /**
   * Crée une organisation personnelle (invisible côté UX) au moment du register.
   * Renvoie le document créé. À utiliser DANS une transaction Mongoose.
   */
  async createPersonal(
    input: CreatePersonalOrganizationInput,
    session?: ClientSession,
  ): Promise<OrganizationDocument> {
    const docs = await this.orgModel.create(
      [
        {
          type: OrganizationType.PERSONAL,
          name: `${input.firstName} ${input.lastName} (personal)`,
          country: input.country,
          city: input.city,
          plan: 'free',
          isActive: true,
          settings: {
            defaultLanguage: input.preferredLanguage ?? 'fr',
            timezone: 'UTC',
          },
        },
      ],
      { session },
    );
    return docs[0];
  }

  async findById(id: string | Types.ObjectId): Promise<OrganizationDocument | null> {
    return this.orgModel.findById(id).exec();
  }
}
