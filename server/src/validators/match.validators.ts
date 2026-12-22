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

export type SimulateDeliveryBody = z.infer<typeof simulateDeliveryBodySchema>;
