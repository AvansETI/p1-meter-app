import { createContext, useContext } from 'react';

export interface AdminValue {
  isAdmin: boolean;
  /** False until the first session check has finished. */
  checked: boolean;
  /** Resolves to whether the password was accepted. */
  login: (password: string) => Promise<boolean>;
  logout: () => Promise<void>;
}

const NO_ADMIN: AdminValue = {
  isAdmin: false,
  checked: true,
  login: () => Promise.resolve(false),
  logout: () => Promise.resolve(),
};

export const AdminContext = createContext<AdminValue>(NO_ADMIN);

export const useAdmin = (): AdminValue => useContext(AdminContext);
