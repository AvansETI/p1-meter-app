import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import { AdminContext } from './context';

/** Asks the API once whether the browser holds an admin cookie; nothing is stored in the app. */
export function AdminProvider({ children }: { children: ReactNode }) {
  const [isAdmin, setIsAdmin] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    void api.adminSession().then((ok) => {
      if (!active) return;
      setIsAdmin(ok);
      setChecked(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (password: string) => {
    const ok = await api.adminLogin(password);
    if (ok) setIsAdmin(true);
    return ok;
  }, []);

  const logout = useCallback(async () => {
    await api.adminLogout();
    setIsAdmin(false);
  }, []);

  const value = useMemo(
    () => ({ isAdmin, checked, login, logout }),
    [isAdmin, checked, login, logout],
  );
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}
