import { z } from 'zod';

export const createPredictionBodySchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)], {
    errorMap: () => ({ message: 'Innings must be 1 or 2' }),
  }),
  over: z
    .number({ invalid_type_error: 'Over must be a number' })
    .int('Over must be an integer')
    .min(1, 'Over must be at least 1'),
  bucket: z.enum(['0-5', '6-10', '11+'], {
    errorMap: () => ({ message: 'Bucket must be one of: 0-5, 6-10, 11+' }),
  }),
});

export type CreatePredictionBody = z.infer<typeof createPredictionBodySchema>;
