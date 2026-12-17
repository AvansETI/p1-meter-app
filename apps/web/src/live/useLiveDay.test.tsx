import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { useLiveDay } from './useLiveDay';

const NOW = new Date('2026-12-17T12:00:00Z');
const wrap = (url: string) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>;
  };

describe('useLiveDay', () => {
  it('reads a past day', () => {
    const { result } = renderHook(() => useLiveDay(NOW), { wrapper: wrap('/live?dag=2026-12-15') });
    expect(result.current.key).toBe('2026-12-15');
  });
  it.each(['', '?dag=2026-12-17', '?dag=2026-12-18', '?dag=nonsense', '?dag=2026-02-31'])(
    'means today for %s',
    (query) => {
      const { result } = renderHook(() => useLiveDay(NOW), { wrapper: wrap(`/live${query}`) });
      expect(result.current.day).toBeUndefined();
      expect(result.current.key).toBeUndefined();
    },
  );
});
