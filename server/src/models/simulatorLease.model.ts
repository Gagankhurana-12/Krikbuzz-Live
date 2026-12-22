import { Schema, model, type Model } from 'mongoose';

export interface ISimulatorLease {
  matchId: string;
  ownerId: string;
  leaseExpiresAt: Date;
  updatedAt: Date;
}

const simulatorLeaseSchema = new Schema<ISimulatorLease>(
  {
    matchId: { type: String, required: true, unique: true, trim: true },
    ownerId: { type: String, required: true },
    leaseExpiresAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
  },
);

simulatorLeaseSchema.index({ leaseExpiresAt: 1 });

export const SimulatorLeaseModel: Model<ISimulatorLease> = model<ISimulatorLease>(
  'SimulatorLease',
  simulatorLeaseSchema,
);
