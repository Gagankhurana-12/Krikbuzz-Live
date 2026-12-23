import type { IBall } from '../models/ball.model.js';
import type { OverPredictionBucket } from '../types/prediction.js';

export const PREDICTION_BUCKETS: OverPredictionBucket[] = ['0-5', '6-10', '11+'];

export const EXACT_BUCKET_POINTS = 10;
export const ADJACENT_BUCKET_POINTS = 3;
export const INCORRECT_BUCKET_POINTS = 0;

const BUCKET_INDEX: Record<OverPredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

/**
 * Returns the 1-indexed over number a persisted delivery belongs to.
 * Handles the engine's post-delivery snapshot where the 6th legal ball of over N
 * is stored with `over: N, ball: 0, isLegalDelivery: true`.
 */
export function getDeliveryOverNumber(
  ball: Pick<IBall, 'over' | 'ball' | 'isLegalDelivery'>,
): number {
  const zeroBasedOver =
    ball.isLegalDelivery && ball.ball === 0 && ball.over > 0 ? ball.over - 1 : ball.over;
  return zeroBasedOver + 1;
}

export function getBucketForRuns(totalRuns: number): OverPredictionBucket {
  if (totalRuns <= 5) return '0-5';
  if (totalRuns <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(
  predicted: OverPredictionBucket,
  actualRuns: number,
): number {
  const actualBucket = getBucketForRuns(actualRuns);
  const distance = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actualBucket]);

  if (distance === 0) return EXACT_BUCKET_POINTS;
  if (distance === 1) return ADJACENT_BUCKET_POINTS;
  return INCORRECT_BUCKET_POINTS;
}
