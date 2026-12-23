import { usableCapacityKwh, type BatterySettings } from '@p1/shared';

/** Quarter hour in hours. */
const H = 0.25;

/** Limits of one battery in kWh per quarter hour (design 2026-12-23 §4.2). */
export interface BatteryPhysics {
  /** Usable capacity: nominal capacity × depth of discharge. */
  usableKwh: number;
  /** One-way efficiency: `sqrt(round trip)`. */
  eta: number;
  /** Most AC energy that can be charged / delivered in one quarter. */
  chargeMaxKwh: number;
  dischargeMaxKwh: number;
}

export function physicsOf(settings: BatterySettings): BatteryPhysics {
  return {
    usableKwh: usableCapacityKwh(settings),
    eta: Math.sqrt(settings.roundTripEfficiencyPercent / 100),
    chargeMaxKwh: (settings.maxChargeW * H) / 1000,
    dischargeMaxKwh: (settings.maxDischargeW * H) / 1000,
  };
}

/** What a strategy wants in a quarter, AC side in kWh; the executor clamps it. */
export interface BatteryRequest {
  charge: number;
  discharge: number;
}

export interface QuarterOutcome {
  /** AC energy actually charged / delivered. */
  charge: number;
  discharge: number;
  soc: number;
  /** Household flows at the meter after the battery. */
  importKwh: number;
  exportKwh: number;
}

const clamp = (x: number, max: number) => Math.min(max, Math.max(0, x));

/**
 * Executes a request for one quarter (design §4.2, §4.3): delivering first, then charging with
 * what is left of the time share; limits on power, capacity and state of charge. The battery
 * serves the household first and only then the grid.
 */
export function executeQuarter(
  p: BatteryPhysics,
  soc: number,
  importKwh: number,
  exportKwh: number,
  request: BatteryRequest,
): QuarterOutcome {
  const discharge = clamp(request.discharge, Math.min(p.dischargeMaxKwh, soc * p.eta));
  const share = 1 - discharge / p.dischargeMaxKwh;
  const charge = clamp(
    request.charge,
    Math.min(p.chargeMaxKwh * Math.max(0, share), (p.usableKwh - soc) / p.eta),
  );
  const toHouse = Math.min(discharge, importKwh);
  const fromSurplus = Math.min(charge, exportKwh);
  return {
    charge,
    discharge,
    soc: Math.min(p.usableKwh, Math.max(0, soc + charge * p.eta - discharge / p.eta)),
    importKwh: importKwh - toHouse + (charge - fromSurplus),
    exportKwh: exportKwh - fromSurplus + (discharge - toHouse),
  };
}
