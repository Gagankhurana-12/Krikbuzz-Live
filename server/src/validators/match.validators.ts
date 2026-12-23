import { z } from 'zod';

export const matchIdParamSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, 'Match ID is required')
    .max(64, 'Match ID is too long')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Match ID contains invalid characters'),
});

export const simulateDeliveryBodySchema = z
  .object({
    batRuns: z.number().int().min(0).max(6).optional(),
    extraRuns: z.number().int().min(0).max(6).optional(),
    extrasType: z.enum(['none', 'wide', 'no_ball', 'bye', 'leg_bye']).optional(),
    wicket: z.boolean().optional(),
    wicketType: z
      .enum(['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket'])
      .nullable()
      .optional(),
    dismissedBatter: z.enum(['striker', 'non_striker']).optional(),
    commentary: z.string().max(300).optional(),
  })
  .optional();

export const ballsQuerySchema = z.object({
  since: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value.trim() === '' ? '0' : value.trim()))
    .refine((value) => /^\d+$/.test(value), 'since must be a non-negative integer')
    .transform((value) => Number(value))
    .refine((value) => Number.isSafeInteger(value) && value >= 0, 'since must be a safe non-negative integer'),
  limit: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value.trim() === '' ? '200' : value.trim()))
    .refine((value) => /^\d+$/.test(value), 'limit must be a positive integer')
    .transform((value) => Number(value))
    .refine((value) => Number.isSafeInteger(value) && value >= 1 && value <= 500, 'limit must be between 1 and 500'),
});

export type SimulateDeliveryBody = z.infer<typeof simulateDeliveryBodySchema>;
