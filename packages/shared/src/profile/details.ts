/**
 * Optional details of the profile flags, stored on the server per household
 * (docs/design/2026-12-29-server-side-settings.md). Strict: the server keeps only valid values.
 */
import { z } from 'zod';

export const ProfileDetailsSchema = z
  .object({
    /** EV charge power in kW. */
    evKw: z.number().min(0.5).max(50).optional(),
    /** EV yearly distance in km. */
    evKm: z.number().min(0).max(200000).optional(),
    /** Electric car: plug-in hybrid or full electric. */
    evType: z.enum(['hybrid', 'electric']).optional(),
    /** Home charging in kWh per year, only when entered (else estimated from `evKm`). */
    evHomeKwh: z.number().min(0).max(100000).optional(),
    /** Solar panels: number, Wp per panel and total kWp (the total follows panels and Wp). */
    solarPanels: z.number().int().min(1).max(500).optional(),
    solarWp: z.number().min(50).max(1000).optional(),
    solarKwp: z.number().min(0.05).max(500).optional(),
    /** Battery capacity in kWh. */
    batteryKwh: z.number().min(0.1).max(500).optional(),
    /** Battery power in kW. */
    batteryKw: z.number().min(0.1).max(100).optional(),
  })
  .strict();
export type ProfileDetails = z.infer<typeof ProfileDetailsSchema>;
