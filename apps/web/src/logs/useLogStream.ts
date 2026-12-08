import { LogEntrySchema, type LogEntry } from '@p1/shared';
import { useEffect, useRef } from 'react';
import { api } from '../api/client';

const RECONNECT_MS = 5_000;

/**
 * New log entries over SSE, oldest first. Only entries after `after` are delivered;
 * toggling `enabled` reconnects from the latest `after`, so a resume catches up on what was missed.
 */
export function useLogStream(
  enabled: boolean,
  after: string | undefined,
  onEntries: (entries: LogEntry[]) => void,
) {
  const onEntriesRef = useRef(onEntries);
  // `after` is only read when connecting: a new entry must not reconnect the stream.
  const afterRef = useRef(after);
  useEffect(() => {
    onEntriesRef.current = onEntries;
    afterRef.current = after;
  });

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let source: EventSource | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = async () => {
      if (stopped) return;
      // Verifies the session and silently reopens it when the API forgot it.
      const check = await api.getCapabilities();
      const url = api.logStreamUrl(afterRef.current);
      if (stopped) return;
      if (!check.ok || !url) {
        reconnectTimer = setTimeout(() => void connect(), RECONNECT_MS);
        return;
      }
      source = new EventSource(url);
      source.addEventListener('log', (event: MessageEvent<string>) => {
        const parsed = LogEntrySchema.array().safeParse(JSON.parse(event.data));
        if (parsed.success && parsed.data.length > 0) onEntriesRef.current(parsed.data);
      });
      source.addEventListener('error', () => {
        if (source?.readyState !== EventSource.CLOSED) return;
        source.close();
        reconnectTimer = setTimeout(() => void connect(), RECONNECT_MS);
      });
    };

    void connect();
    return () => {
      stopped = true;
      source?.close();
      clearTimeout(reconnectTimer);
    };
  }, [enabled]);
}
