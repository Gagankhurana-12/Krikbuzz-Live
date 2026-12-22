import { SimulatorLeaseModel } from '../models/simulatorLease.model.js';

/**
 * Atomic MongoDB-backed distributed lease for simulator leadership.
 * Prevents two server instances from generating deliveries for the same match concurrently.
 */
export async function acquireOrRenewLease(
  matchId: string,
  ownerId: string,
  leaseDurationMs: number,
): Promise<boolean> {
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs);

  try {
    const lease = await SimulatorLeaseModel.findOneAndUpdate(
      {
        matchId,
        $or: [{ ownerId }, { leaseExpiresAt: { $lte: now } }],
      },
      {
        $set: {
          ownerId,
          leaseExpiresAt,
          updatedAt: now,
        },
        $setOnInsert: {
          matchId,
        },
      },
      {
        upsert: true,
        new: true,
      },
    );

    return lease?.ownerId === ownerId;
  } catch (error) {
    // Duplicate key error means another instance holds an unexpired lease.
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
    ) {
      return false;
    }
    throw error;
  }
}

export async function releaseLease(matchId: string, ownerId: string): Promise<void> {
  await SimulatorLeaseModel.deleteOne({ matchId, ownerId });
}

export async function getActiveLease(matchId: string) {
  const now = new Date();
  return SimulatorLeaseModel.findOne({
    matchId,
    leaseExpiresAt: { $gt: now },
  }).lean();
}
