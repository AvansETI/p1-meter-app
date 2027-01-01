import { z } from 'zod';
import { PERIODS } from './calendar';
import { HistoryCostsSchema } from './costs';

export const PeriodSchema = z.enum(PERIODS);

export const TotalsSchema = z.object({
  importKwh: z.number().nullable(),
  exportKwh: z.number().nullable().optional(),
  netKwh: z.number().nullable().optional(),
  gasM3: z.number().nullable().optional(),
  /** False when data is missing in (part of) the period; the totals are then a lower bound. */
  complete: z.boolean(),
});
export type Totals = z.infer<typeof TotalsSchema>;

export const HistoryBucketSchema = z.object({
  start: z.string(),
  importKwh: z.number().nullable(),
  exportKwh: z.number().nullable().optional(),
  netKwh: z.number().nullable().optional(),
  gasM3: z.number().nullable().optional(),
  /** The values include use during an earlier gap, not broken down. */
  spansGap: z.literal(true).optional(),
  gapStart: z.string().optional(),
});
export type HistoryBucket = z.infer<typeof HistoryBucketSchema>;

export const HistoryPricesSchema = z.object({
  /** Same buckets and order as the history; empty without tariffs. */
  buckets: z.array(
    z.object({
      start: z.string(),
      /** Realised all-in €/kWh bought and fed in, €/m³, over the bucket; null without use. */
      buy: z.number().nullable(),
      sell: z.number().nullable(),
      gas: z.number().nullable(),
      /** € paid for import, earned by export and paid for gas; null without use. */
      buyEur: z.number().nullable(),
      sellEur: z.number().nullable(),
      gasEur: z.number().nullable(),
    }),
  ),
});
export type HistoryPrices = z.infer<typeof HistoryPricesSchema>;

export const HistorySchema = z.object({
  period: PeriodSchema,
  /** ISO, local period boundaries (Europe/Amsterdam). */
  start: z.string(),
  end: z.string(),
  /** Date (YYYY-MM-DD) of the household's first data point; navigation stops there. */
  firstData: z.string(),
  buckets: z.array(HistoryBucketSchema),
  totals: TotalsSchema,
  /** The comparable part of the previous period; null when unknown. */
  previous: TotalsSchema.nullable(),
  /** Costs per bucket, totals and forecast; absent without tariffs (costs design §7.1). */
  costs: HistoryCostsSchema.optional(),
});
export type History = z.infer<typeof HistorySchema>;
