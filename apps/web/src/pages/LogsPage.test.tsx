import type { LogEntry } from '@p1/shared';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createContext, useContext, type ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navItems } from '../navigation';
import { FakeEventSource, installFakeEventSource } from '../test/eventsource';
import { SIGNATURE, capabilities, sessionResponse } from '../test/fixtures';
import { renderWithProviders } from '../test/render';
import LogsPage from './LogsPage';
import { formatUptime } from './formatUptime';
import { PAGE_LOAD } from '../test/timing';

vi.mock('@ionic/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@ionic/react')>();
  const Select = createContext<(value: string) => void>(() => {});
  const IonSegment = (props: ComponentProps<typeof actual.IonSegment>) => (
    <Select.Provider value={(value) => props.onIonChange?.({ detail: { value } } as never)}>
      {props.children}
    </Select.Provider>
  );
  const IonSegmentButton = (props: ComponentProps<typeof actual.IonSegmentButton>) => {
    const select = useContext(Select);
    return <button onClick={() => select(String(props.value))}>{props.children}</button>;
  };
  return { ...actual, IonSegment, IonSegmentButton };
});

const entry = (n: number, overrides: Partial<LogEntry> = {}): LogEntry => ({
  time: new Date(Date.UTC(2026, 11, 8, 10, 0, n)).toISOString(),
  level: 'info',
  message: `message ${n}`,
  fw: '1.2.3',
  uptimeMs: 3_725_000,
  ...overrides,
});

const caps = { hasLogs: true };

/** Answers session/capabilities and records the /logs queries; `pages` are served in order. */
function setup(pages: Array<{ entries: LogEntry[]; nextBefore: string | null }>) {
  const queue = [...pages];
  const queries: URLSearchParams[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = new URL(input as string, 'http://localhost');
    const json = (body: unknown) =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    if (url.pathname.endsWith('/session')) return json(sessionResponse(caps));
    if (url.pathname.endsWith('/capabilities')) return json(capabilities(caps));
    if (url.pathname.endsWith('/logs')) {
      queries.push(url.searchParams);
      return json(queue.shift() ?? { entries: [], nextBefore: null });
    }
    return Promise.reject(new Error(`unexpected fetch ${url.pathname}`));
  });
  renderWithProviders(
    <MemoryRouter>
      <LogsPage />
    </MemoryRouter>,
    { emonId: SIGNATURE },
  );
  return queries;
}

const stream = async (count = 1) => {
  await waitFor(() => expect(FakeEventSource.instances).toHaveLength(count));
  return FakeEventSource.instances[count - 1]!;
};

beforeEach(() => installFakeEventSource());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('formatUptime', () => {
  it.each([
    [2_000, '2s'],
    [62_000, '1m 2s'],
    [3_725_000, '1h 2m 5s'],
    [90_061_000, '1d 1h 1m 1s'],
    [3_600_000, '1h 0m 0s'],
  ])('formats %i ms as %s', (ms, expected) => {
    expect(formatUptime(ms)).toBe(expected);
  });
});

describe('LogsPage', () => {
  it('lists entries newest first with level, firmware and uptime', async () => {
    setup([{ entries: [entry(2, { level: 'error' }), entry(1)], nextBefore: null }]);
    const messages = await screen.findAllByText(/^message \d$/, {}, PAGE_LOAD);
    expect(messages.map((m) => m.textContent)).toEqual(['message 2', 'message 1']);
    expect(screen.getByText('FOUT')).toBeInTheDocument();
    expect(screen.getByText('INFO')).toBeInTheDocument();
    expect(screen.getAllByText('uptime 1h 2m 5s')).toHaveLength(2);
  });

  it('shows the empty state', async () => {
    setup([{ entries: [], nextBefore: null }]);
    expect(
      await screen.findByText('Geen loggings in deze periode', {}, PAGE_LOAD),
    ).toBeInTheDocument();
  });

  it('requests all levels for 24 hours by default and reloads on a filter change', async () => {
    const queries = setup([]);
    await waitFor(() => expect(queries).toHaveLength(1), PAGE_LOAD);
    const [first] = queries;
    expect(first?.get('minLevel')).toBe('debug');
    const span = Date.parse(first!.get('to')!) - Date.parse(first!.get('from')!);
    expect(span).toBe(24 * 3_600_000);

    fireEvent.click(screen.getByText('Waarschuwing+'));
    await waitFor(() => expect(queries).toHaveLength(2));
    expect(queries[1]?.get('minLevel')).toBe('warning');

    fireEvent.click(screen.getByText('7 dagen'));
    await waitFor(() => expect(queries).toHaveLength(3));
    const last = queries[2]!;
    expect(Date.parse(last.get('to')!) - Date.parse(last.get('from')!)).toBe(7 * 24 * 3_600_000);
  });

  it('requests a custom range and keeps the stream off for a range in the past', async () => {
    const queries = setup([]);
    await stream();
    fireEvent.click(screen.getByText('Eigen periode'));
    fireEvent.change(screen.getByLabelText('Van'), { target: { value: '2026-12-01T08:00' } });
    fireEvent.change(screen.getByLabelText('Tot'), { target: { value: '2026-12-02T09:30' } });
    await waitFor(
      () => expect(queries.at(-1)?.get('from')).toBe(new Date('2026-12-01T08:00').toISOString()),
      PAGE_LOAD,
    );
    expect(queries.at(-1)?.get('to')).toBe(new Date('2026-12-02T09:30').toISOString());
    await waitFor(() => expect(FakeEventSource.instances[0]?.close).toHaveBeenCalled());
  });

  it('shows a hint and does not fetch for an invalid or too long range', async () => {
    const queries = setup([]);
    await waitFor(() => expect(queries).toHaveLength(1), PAGE_LOAD);
    fireEvent.click(screen.getByText('Eigen periode'));
    // The default custom range (last 24 hours) is valid and loads once.
    await waitFor(() => expect(queries).toHaveLength(2));
    const hint = 'Kies een periode van maximaal 30 dagen';
    fireEvent.change(screen.getByLabelText('Van'), { target: { value: '2026-10-01T08:00' } });
    fireEvent.change(screen.getByLabelText('Tot'), { target: { value: '2026-12-01T08:00' } });
    expect(screen.getByText(hint)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tot'), { target: { value: '2026-09-01T08:00' } });
    expect(screen.getByText(hint)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tot'), { target: { value: '' } });
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(queries).toHaveLength(2);
  });

  it('loads the next page with nextBefore', async () => {
    const before = entry(1).time;
    const queries = setup([
      { entries: [entry(2)], nextBefore: before },
      { entries: [entry(1)], nextBefore: null },
    ]);
    fireEvent.click(await screen.findByText('Meer laden', {}, PAGE_LOAD));
    expect(await screen.findByText('message 1')).toBeInTheDocument();
    expect(queries[1]?.get('before')).toBe(before);
    expect(screen.getByText('message 2')).toBeInTheDocument();
    expect(screen.queryByText('Meer laden')).toBeNull();
  });

  it('prepends streamed entries and skips duplicates', async () => {
    setup([{ entries: [entry(2)], nextBefore: null }]);
    await screen.findByText('message 2', {}, PAGE_LOAD);
    const source = await stream();
    expect(source.url).toContain(`after=${encodeURIComponent(entry(2).time)}`);
    act(() => source.emit('log', [entry(2), entry(3), entry(4, { level: 'warning' })]));
    await screen.findByText('message 4');
    const messages = screen.getAllByText(/^message \d$/).map((m) => m.textContent);
    expect(messages).toEqual(['message 4', 'message 3', 'message 2']);
  });

  it('closes the stream while paused and reopens it on resume', async () => {
    setup([{ entries: [entry(1)], nextBefore: null }]);
    const source = await stream();
    fireEvent.click(screen.getByLabelText('Live updates pauzeren'));
    await waitFor(() => expect(source.close).toHaveBeenCalled(), PAGE_LOAD);
    expect(screen.getByText('Live updates gepauzeerd')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Live updates hervatten'));
    await stream(2);
  });
});

describe('navigation', () => {
  it('offers Logs on desktop only for kits with logs', () => {
    expect(navItems(false, true, true).map((i) => i.tab)).toContain('logs');
    expect(navItems(false, true, false).map((i) => i.tab)).not.toContain('logs');
    expect(navItems(false, true).map((i) => i.tab)).not.toContain('logs');
    // On mobile the tab bar has no room; Logs is reached from Settings.
    expect(navItems(true, false, true).map((i) => i.tab)).not.toContain('logs');
  });
});
