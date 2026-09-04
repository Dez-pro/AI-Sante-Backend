import { HttpException } from '@nestjs/common';
import { Types } from 'mongoose';
import { SafetyDecision } from '../schemas/rehab-session.schema';
import { RehabService } from './rehab.service';

const createQuery = (value: unknown): any => {
  const query: any = {
    limit: jest.fn(),
    exec: jest.fn().mockResolvedValue(value),
  };
  query.limit.mockReturnValue(query);
  return query;
};

describe('RehabService safety gate', () => {
  it('returns HTTP 423 when the safety gate blocks a session start', async () => {
    const exerciseId = new Types.ObjectId();
    const diseaseId = new Types.ObjectId();
    const patientId = new Types.ObjectId();
    const alternative = { _id: new Types.ObjectId() };
    const exercise = {
      _id: exerciseId,
      code: 'knee-flexion',
      category: 'knee',
      isVrEnabled: false,
    };
    const exerciseModel = {
      findById: jest.fn().mockReturnValue(createQuery(exercise)),
      find: jest.fn().mockReturnValue(createQuery([alternative])),
    };
    const sessionModel = {
      create: jest.fn().mockResolvedValue({}),
    };
    const safetyGate = {
      evaluate: jest.fn().mockResolvedValue({
        decision: SafetyDecision.BLOCK,
        warnings: [{ code: 'pain', message: 'Pain too high' }],
        blockedReason: 'Stop for now',
        alternativeExerciseIds: [],
      }),
    };
    const service = new RehabService(
      exerciseModel as any,
      {} as any,
      sessionModel as any,
      safetyGate as any,
      { log: jest.fn() } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    let thrown: unknown;
    try {
      await service.startSession(patientId, {
        exerciseId: String(exerciseId),
        diseaseId: String(diseaseId),
      });
    } catch (err: unknown) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(HttpException);
    const exception = thrown as HttpException;
    expect(exception.getStatus()).toBe(423);
    expect(exception.getResponse()).toMatchObject({
      statusCode: 423,
      code: 'safety_gate_blocked',
      message: 'Stop for now',
      alternativeExerciseIds: [alternative._id],
    });
    expect(sessionModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId,
        exerciseId,
        diseaseId,
      }),
    );
  });
});
