import { Types } from 'mongoose';
import { DoctorStatus } from '@common/enums/role.enum';
import { DoctorsService } from './doctors.service';

const createQuery = (value: unknown): any => {
  const query: any = {
    sort: jest.fn(),
    skip: jest.fn(),
    limit: jest.fn(),
    populate: jest.fn(),
    exec: jest.fn().mockResolvedValue(value),
  };
  query.sort.mockReturnValue(query);
  query.skip.mockReturnValue(query);
  query.limit.mockReturnValue(query);
  query.populate.mockReturnValue(query);
  return query;
};

describe('DoctorsService admin organization scope', () => {
  it('scopes admin list queries to the admin organization', async () => {
    const orgId = new Types.ObjectId();
    const findQuery = createQuery([]);
    const profileModel = {
      find: jest.fn().mockReturnValue(findQuery),
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    const service = new DoctorsService(
      profileModel as any,
      {} as any,
      {} as any,
    );

    await service.listByStatus(DoctorStatus.PENDING, 1, 20, orgId);

    const findFilter = profileModel.find.mock.calls[0][0];
    const countFilter = profileModel.countDocuments.mock.calls[0][0];
    expect(findFilter.doctorStatus).toBe(DoctorStatus.PENDING);
    expect(String(findFilter.organizationId)).toBe(String(orgId));
    expect(countFilter.doctorStatus).toBe(DoctorStatus.PENDING);
    expect(String(countFilter.organizationId)).toBe(String(orgId));
  });

  it('scopes admin document URL lookup to the admin organization', async () => {
    const orgId = new Types.ObjectId();
    const docId = new Types.ObjectId();
    const storageKey = 'doctor-documents/license.pdf';
    const profileModel = {
      findOne: jest.fn().mockReturnValue(
        createQuery({
          documents: [{ _id: docId, storageKey }],
        }),
      ),
    };
    const storage = {
      getSignedUrl: jest.fn().mockResolvedValue({ url: 'signed-url' }),
    };
    const service = new DoctorsService(
      profileModel as any,
      storage as any,
      {} as any,
    );

    await service.getDocumentSignedUrl(new Types.ObjectId(), String(docId), orgId);

    const filter = profileModel.findOne.mock.calls[0][0];
    expect(String(filter.organizationId)).toBe(String(orgId));
    expect(storage.getSignedUrl).toHaveBeenCalledWith({
      storageKey,
      expiresInSeconds: 5 * 60,
    });
  });
});
