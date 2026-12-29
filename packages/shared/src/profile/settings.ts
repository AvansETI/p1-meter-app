/** The household profile stored per signature (docs/design/2026-12-29-server-side-settings.md §4). */
import { z } from 'zod';
import { ProfileDetailsSchema } from './details';
import { HouseholdProfileSchema, HEATINGS } from './household';

export const ProfileBodySchema = z
  .object({
    profile: HouseholdProfileSchema.strict(),
    details: ProfileDetailsSchema,
    /** Publish the profile (without details) under an anonymous code, to compare. */
    share: z.boolean(),
  })
  .strict();
export type ProfileBody = z.infer<typeof ProfileBodySchema>;

export const ProfileResponseSchema = z.object({
  /** Null when no device of the household has saved a profile yet. */
  settings: ProfileBodySchema.nullable(),
  updatedAt: z.string().nullable(),
});
export type ProfileResponse = z.infer<typeof ProfileResponseSchema>;

export const ProfileSavedSchema = z.object({ updatedAt: z.string() });
export type ProfileSaved = z.infer<typeof ProfileSavedSchema>;

/** Admin selection of households by profile (§4); every filter is optional. */
export const AdminHouseholdsQuerySchema = z
  .object({
    ev: z.enum(['true', 'false']).optional(),
    solar: z.enum(['true', 'false']).optional(),
    battery: z.enum(['true', 'false']).optional(),
    heating: z.enum(HEATINGS).optional(),
  })
  .strict();
export type AdminHouseholdsQuery = z.infer<typeof AdminHouseholdsQuerySchema>;

export interface AdminHousehold {
  signature: string;
  profile: z.infer<typeof HouseholdProfileSchema>;
  share: boolean;
  updatedAt: string;
}
