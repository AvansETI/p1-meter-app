import { z } from 'zod';

export const EMON_NAME_MAX = 30;

/** Display name of an EMON (docs/design/2026-12-08-multiple-emons.md §4a); empty means none. */
export const EmonNameSchema = z
  .string()
  .trim()
  .max(EMON_NAME_MAX)
  .refine((value) => !/\p{Cc}/u.test(value));

export const NameBodySchema = z.object({ name: EmonNameSchema }).strict();
export type NameBody = z.infer<typeof NameBodySchema>;

export const NameResponseSchema = z.object({ name: z.string().nullable() });
export type NameResponse = z.infer<typeof NameResponseSchema>;
