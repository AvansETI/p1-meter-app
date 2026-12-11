import { PROFILES, profileFor, type DeviceProfile } from './profile/device';

export type NormalizeResult = { ok: true; candidates: string[] } | { ok: false };

/** Upper bound for a valid canonical signature; used to guard query building. */
export const SIGNATURE_PATTERN = /^[0-9A-Z-]{1,64}$/;

/** Uppercases, trims and strips a known prefix; returns the profile when one was present. */
function splitPrefix(input: string): { profile?: DeviceProfile; rest: string } {
  const value = input.trim().toUpperCase();
  const profile = PROFILES.find((candidate) => value.startsWith(candidate.prefix));
  return { profile, rest: profile ? value.slice(profile.prefix.length) : value };
}

/**
 * Turns user input (dynamic part, optionally with dashes/spaces, or the full EMON ID) into the
 * canonical signature candidates, newest profile first, e.g.
 * `a1b2c3000000` → `2026-MNEXT-EMON-V02-A1B2C3-000000`, `2019-ETI-EMON-V01-A1B2C3-000000`.
 * A pasted prefix selects its profile; without one every profile is a candidate.
 */
export function normalizeEmonId(input: string): NormalizeResult {
  const { profile, rest } = splitPrefix(input);
  const dynamic = rest.replace(/[\s-]/g, '');
  const profiles = profile ? [profile] : PROFILES;
  const candidates = profiles
    .filter((candidate) => candidate.dynamicPattern.test(dynamic))
    .map((candidate) => `${candidate.prefix}-${dynamic.slice(0, 6)}-${dynamic.slice(6)}`);
  return candidates.length > 0 ? { ok: true, candidates } : { ok: false };
}

/** The part a user recognises and types: `XXXXXX-XXXXXX`. */
export function formatDynamicPart(signature: string) {
  const profile = profileFor(signature);
  return profile ? signature.slice(profile.prefix.length + 1) : signature;
}

/**
 * Formats partial input while typing: uppercase, only hex characters, dash after six.
 * Leaves anything that is not hex out, so the field cannot hold invalid characters.
 */
export function formatEmonIdInput(input: string): string {
  const hex = splitPrefix(input)
    .rest.replace(/[^0-9A-F]/g, '')
    .slice(0, 12);
  return hex.length > 6 ? `${hex.slice(0, 6)}-${hex.slice(6)}` : hex;
}

/** Safe form for logs: keeps only the prefix and the last four characters. */
export function maskSignature(signature: string) {
  const prefix = profileFor(signature)?.prefix ?? '';
  return `${prefix}-…-${signature.slice(-4)}`;
}
