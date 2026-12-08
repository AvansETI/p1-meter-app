/**
 * Physical limits for a counter step (docs/design/2026-12-08-counter-jumps.md §2). A bigger
 * step between two readings cannot be real use: the kit re-based its counters, or the meter was
 * replaced. Generous on purpose (a 3 x 80 A connection is ~55 kW).
 */
export const MAX_ELECTRICITY_KW = 500;
export const MAX_GAS_M3_PER_HOUR = 100;

/** The largest plausible step (kWh or m³) of a counter over `hours`. */
export function maxCounterStep(field: string, hours: number): number {
  return (field === 'gas_delivered' ? MAX_GAS_M3_PER_HOUR : MAX_ELECTRICITY_KW) * hours;
}
