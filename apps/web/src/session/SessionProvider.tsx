import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SessionResponse } from '@p1/shared';
import { SessionContext, type SessionState } from './context';
import { api } from '../api/client';
import { useSettings } from '../settings/context';
import { sharedGas } from '../settings/storage';

const readyState = (data: SessionResponse): SessionState => ({
  status: 'ready',
  capabilities: data.capabilities,
});

export function SessionProvider({ children }: { children: ReactNode }) {
  const {
    settings,
    activeEmon,
    emons,
    setEmonId,
    addEmon,
    switchEmon,
    removeEmon,
    setEmonName,
    markGasSynced,
  } = useSettings();
  const queryClient = useQueryClient();
  const [state, setState] = useState<SessionState>(() =>
    settings.emonId ? { status: 'loading' } : { status: 'none' },
  );
  // The EMON whose session was opened by switchTo()/add(), so the effect does not open it twice.
  const opened = useRef<string | undefined>(undefined);

  // Reopen the session for a stored EMON ID (app start, or after the API restarted).
  useEffect(() => {
    if (!settings.emonId) return;
    if (opened.current === settings.emonId) return;
    let active = true;
    setState((current) => (current.status === 'loading' ? current : { status: 'loading' }));
    void api.ensureSession(settings.emonId).then((result) => {
      if (!active) return;
      if (result.ok) {
        opened.current = result.data.signature;
        setEmonName(result.data.signature, result.data.name);
        setState(readyState(result.data));
      } else {
        setState({ status: 'error', error: result.error });
      }
    });
    return () => {
      active = false;
    };
  }, [settings.emonId, setEmonName]);

  const start = useCallback(
    async (emonId: string) => {
      const result = await api.openSession(emonId);
      if (result.ok) {
        opened.current = result.data.signature;
        setEmonName(result.data.signature, result.data.name);
        setState(readyState(result.data));
        setEmonId(result.data.signature);
      }
      return result;
    },
    [setEmonId, setEmonName],
  );

  // A gas change of the current EMON that has not been sent yet goes out under its own session,
  // before the session changes; afterwards it would be dropped (§8 of the multiple-emons design).
  const flushGas = useCallback(async () => {
    if (!settings.gasDirty || !activeEmon || settings.gasSyncedFor !== activeEmon) return;
    const sent = sharedGas(settings.gas);
    const result = await api.saveGasSettings(sent);
    if (result.ok) markGasSynced(sent, activeEmon);
  }, [settings.gas, settings.gasDirty, settings.gasSyncedFor, activeEmon, markGasSynced]);

  const add = useCallback(
    async (emonId: string) => {
      await flushGas();
      const result = await api.openSession(emonId);
      if (result.ok) {
        // No data of the previous EMON may show for the new one.
        queryClient.clear();
        opened.current = result.data.signature;
        addEmon(result.data.signature);
        setEmonName(result.data.signature, result.data.name);
        setState(readyState(result.data));
      }
      return result;
    },
    [flushGas, addEmon, setEmonName, queryClient],
  );

  const switchTo = useCallback(
    async (emonId: string) => {
      const previous = state;
      await flushGas();
      setState({ status: 'loading' });
      const result = await api.ensureSession(emonId);
      if (!result.ok) {
        setState(previous);
        return result;
      }
      queryClient.clear();
      opened.current = result.data.signature;
      switchEmon(emonId);
      setEmonName(emonId, result.data.name);
      setState(readyState(result.data));
      return result;
    },
    [state, flushGas, switchEmon, setEmonName, queryClient],
  );

  const remove = useCallback(
    async (emonId: string) => {
      const wasActive = emonId === activeEmon;
      const noneLeft = wasActive && emons.every((emon) => emon.id === emonId);
      removeEmon(emonId);
      if (!wasActive) return;
      queryClient.clear();
      if (noneLeft) {
        opened.current = undefined;
        await api.closeSession();
        setState({ status: 'none' });
      } else {
        setState({ status: 'loading' });
      }
    },
    [activeEmon, emons, removeEmon, queryClient],
  );

  const clear = useCallback(async () => {
    if (activeEmon) {
      await remove(activeEmon);
    } else {
      await api.closeSession();
      setState({ status: 'none' });
    }
  }, [activeEmon, remove]);

  const value = useMemo(
    () => ({ state, start, clear, add, switchTo, remove }),
    [state, start, clear, add, switchTo, remove],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
