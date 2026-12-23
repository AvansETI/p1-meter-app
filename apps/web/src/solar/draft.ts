import {
  installedKwp,
  SOLAR_DEFAULTS,
  SolarSettingsSchema,
  type SolarSettings,
  type YieldSource,
} from '@p1/shared';
import {
  draftOf as batteryDraftOf,
  settingsOf as batterySettingsOf,
  type Field,
} from '../battery/draft';
import { parseNumber } from '../battery/format';

export type SolarField =
  'panels' | 'wattPeakPerPanel' | 'azimuthDegrees' | 'tiltDegrees' | 'shadingPercent' | 'priceEur';

/** Fields in the order of the form. */
export const SOLAR_FIELDS: SolarField[] = [
  'panels',
  'wattPeakPerPanel',
  'azimuthDegrees',
  'tiltDegrees',
  'shadingPercent',
  'priceEur',
];

export interface SolarDraft {
  fields: Record<SolarField, string>;
  yieldSource: YieldSource;
  withBattery: boolean;
  battery: Record<Field, string>;
}

const text = (value: number | undefined) =>
  value === undefined ? '' : String(value).replace('.', ',');

export function solarDraftOf(settings: SolarSettings | null): SolarDraft {
  return {
    fields: {
      panels: text(settings?.panels),
      wattPeakPerPanel: text(settings?.wattPeakPerPanel ?? SOLAR_DEFAULTS.wattPeakPerPanel),
      azimuthDegrees: text(settings?.azimuthDegrees ?? SOLAR_DEFAULTS.azimuthDegrees),
      tiltDegrees: text(settings?.tiltDegrees ?? SOLAR_DEFAULTS.tiltDegrees),
      shadingPercent: text(settings?.shadingPercent ?? SOLAR_DEFAULTS.shadingPercent),
      priceEur: text(settings?.priceEur),
    },
    yieldSource: settings?.yieldSource ?? SOLAR_DEFAULTS.yieldSource,
    withBattery: settings?.battery !== undefined,
    battery: batteryDraftOf(settings?.battery ?? null),
  };
}

/** The values typed in, as settings; null when they do not pass the shared schema. */
export function solarSettingsOf(draft: SolarDraft): SolarSettings | null {
  const n = (f: SolarField) => parseNumber(draft.fields[f]);
  const battery = draft.withBattery ? batterySettingsOf(draft.battery) : undefined;
  if (draft.withBattery && !battery) return null;
  const parsed = SolarSettingsSchema.safeParse({
    panels: n('panels'),
    wattPeakPerPanel: n('wattPeakPerPanel'),
    azimuthDegrees: n('azimuthDegrees'),
    tiltDegrees: n('tiltDegrees'),
    shadingPercent: n('shadingPercent'),
    yieldSource: draft.yieldSource,
    priceEur: n('priceEur'),
    ...(battery && { battery }),
  });
  return parsed.success ? parsed.data : null;
}

/** Total installed power of the typed values, for the line under the form; null when unknown. */
export function draftKwp(draft: SolarDraft): number | null {
  const panels = parseNumber(draft.fields.panels);
  const wp = parseNumber(draft.fields.wattPeakPerPanel);
  return panels !== null && wp !== null ? installedKwp({ panels, wattPeakPerPanel: wp }) : null;
}
