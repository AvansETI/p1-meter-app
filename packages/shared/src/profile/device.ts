/** Static description of a logger type, selected by the signature prefix. */
export interface DeviceProfile {
  prefix: string;
  /** Dynamic part without dashes: chip ID + flash chip ID (V01) or the full station MAC (V02). */
  dynamicPattern: RegExp;
  sampleIntervalSec: number;
  liveMaxAgeSec: number;
  /** Whether the kit writes an event log (`EMON_LOG_MEASUREMENT`). */
  supportsLogs: boolean;
  /** Hardware version of the kit board, shown in Settings. */
  hardwareVersion: string;
}

/** InfluxDB measurement written by the parser for every kit generation. */
export const EMON_MEASUREMENT = 'dsmr';

/** InfluxDB measurement with the kit event log (one point per message). */
export const EMON_LOG_MEASUREMENT = 'kit_log';

/** 2019 kit (ESP8266). */
export const EMON_V01: DeviceProfile = {
  prefix: '2019-ETI-EMON-V01',
  dynamicPattern: /^[0-9A-F]{12}$/,
  sampleIntervalSec: 20,
  liveMaxAgeSec: 300,
  supportsLogs: false,
  hardwareVersion: '2.1',
};

/** 2026 kit (ESP32-C3). */
export const EMON_V02: DeviceProfile = {
  prefix: '2026-MNEXT-EMON-V02',
  dynamicPattern: /^[0-9A-F]{12}$/,
  sampleIntervalSec: 20,
  liveMaxAgeSec: 300,
  supportsLogs: true,
  hardwareVersion: '3.1',
};

/** All known profiles, newest first: the order in which candidates are looked up. */
export const PROFILES: readonly DeviceProfile[] = [EMON_V02, EMON_V01];

/** The profile a signature belongs to, or undefined for an unknown prefix. */
export function profileFor(signature: string): DeviceProfile | undefined {
  return PROFILES.find((profile) => signature.startsWith(`${profile.prefix}-`));
}

/** Human-readable kit generation for a signature, e.g. `2026`; undefined if unknown. */
export function kitGeneration(signature: string): string | undefined {
  return profileFor(signature)?.prefix.slice(0, 4);
}
