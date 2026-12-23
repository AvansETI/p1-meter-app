import { BATTERY_DEFAULTS, BatterySettingsSchema, type BatterySettings } from '@p1/shared';
import { parseNumber } from './format';

export type Field =
  | 'capacityKwh'
  | 'depthOfDischargePercent'
  | 'purchaseEur'
  | 'roundTripEfficiencyPercent'
  | 'maxChargeW'
  | 'maxDischargeW'
  | 'compensationPerKwh'
  | 'feePerKwh';

export const MAIN: Field[] = [
  'capacityKwh',
  'depthOfDischargePercent',
  'purchaseEur',
  'roundTripEfficiencyPercent',
  'maxChargeW',
  'maxDischargeW',
];
export const SCENARIO: Field[] = ['compensationPerKwh', 'feePerKwh'];

const text = (value: number | undefined) =>
  value === undefined ? '' : String(value).replace('.', ',');

export function draftOf(settings: BatterySettings | null): Record<Field, string> {
  return {
    capacityKwh: text(settings?.capacityKwh),
    depthOfDischargePercent: text(
      settings?.depthOfDischargePercent ?? BATTERY_DEFAULTS.depthOfDischargePercent,
    ),
    purchaseEur: text(settings?.purchaseEur),
    roundTripEfficiencyPercent: text(
      settings?.roundTripEfficiencyPercent ?? BATTERY_DEFAULTS.roundTripEfficiencyPercent,
    ),
    maxChargeW: text(settings?.maxChargeW ?? BATTERY_DEFAULTS.maxChargeW),
    maxDischargeW: text(settings?.maxDischargeW ?? BATTERY_DEFAULTS.maxDischargeW),
    compensationPerKwh: text(settings?.scenario?.compensationPerKwh),
    feePerKwh: text(settings?.scenario?.feePerKwh),
  };
}

/** The values typed in, as settings; null when they do not pass the shared schema. */
export function settingsOf(draft: Record<Field, string>): BatterySettings | null {
  const n = (f: Field) => parseNumber(draft[f]);
  const compensation = n('compensationPerKwh');
  const fee = n('feePerKwh');
  const parsed = BatterySettingsSchema.safeParse({
    capacityKwh: n('capacityKwh'),
    depthOfDischargePercent: n('depthOfDischargePercent'),
    purchaseEur: n('purchaseEur'),
    roundTripEfficiencyPercent: n('roundTripEfficiencyPercent'),
    maxChargeW: n('maxChargeW'),
    maxDischargeW: n('maxDischargeW'),
    ...(compensation !== null || fee !== null
      ? {
          scenario: {
            ...(compensation !== null && { compensationPerKwh: compensation }),
            ...(fee !== null && { feePerKwh: fee }),
          },
        }
      : {}),
  });
  return parsed.success ? parsed.data : null;
}
