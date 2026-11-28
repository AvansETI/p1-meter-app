import { createPresets, presetTable } from '@p1/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '../api/client';
import { unwrap } from '../api/unwrap';

export const PRESETS_KEY = ['presets'] as const;

/** Presets from the API, or the bundled ones while loading and when the request fails (offline). */
export function usePresets() {
  const query = useQuery({ queryKey: PRESETS_KEY, queryFn: () => unwrap(api.getPresets()) });
  const table = query.data ?? presetTable;
  return useMemo(() => ({ table, ...createPresets(table) }), [table]);
}
