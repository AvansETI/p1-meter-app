import type { ApiErrorCode, Capabilities, SessionResponse } from '@p1/shared';
import { createContext, useContext } from 'react';
import type { ApiResult } from '../api/client';

export type SessionState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'ready'; capabilities: Capabilities }
  | { status: 'error'; error: ApiErrorCode };

export interface SessionValue {
  state: SessionState;
  /** Checks an EMON ID entered by the user; on success it is stored and becomes active. */
  start: (emonId: string) => Promise<ApiResult<SessionResponse>>;
  /** Removes the active EMON and its session data (the next EMON, if any, becomes active). */
  clear: () => Promise<void>;
  /** Checks an EMON ID, adds it to the list and activates it; the cache is cleared. */
  add: (emonId: string) => Promise<ApiResult<SessionResponse>>;
  /** Opens the target's session first; only on success it becomes active and the cache is cleared. */
  switchTo: (emonId: string) => Promise<ApiResult<SessionResponse>>;
  /** Removes an EMON from the list; the session closes when none is left. */
  remove: (emonId: string) => Promise<void>;
}

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
