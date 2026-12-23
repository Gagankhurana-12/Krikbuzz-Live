import { z } from 'zod';

export const commentaryQuerySchema = z.object({
  since: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value.trim() === '' ? '0' : value.trim()))
    .refine((value) => /^\d+$/.test(value), 'since must be a non-negative integer')
    .transform((value) => Number(value))
    .refine(
      (value) => Number.isSafeInteger(value) && value >= 0,
      'since must be a safe non-negative integer',
    ),
  limit: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value.trim() === '' ? '100' : value.trim()))
    .refine((value) => /^\d+$/.test(value), 'limit must be a positive integer')
    .transform((value) => Number(value))
    .refine(
      (value) => Number.isSafeInteger(value) && value >= 1 && value <= 200,
      'limit must be between 1 and 200',
    ),
});

export const askMatchBodySchema = z.object({
  question: z
    .string({ required_error: 'Question is required' })
    .trim()
    .min(3, 'Question must be at least 3 characters')
    .max(400, 'Question cannot exceed 400 characters'),
});

export type AskMatchBody = z.infer<typeof askMatchBodySchema>;
