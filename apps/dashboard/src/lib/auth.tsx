import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { createApiClient, type ApiClient } from './api.js';

const SESSION_KEY = 'invite_admin_secret';

function readSessionSecret(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function writeSessionSecret(secret: string | null): void {
  try {
    if (secret) {
      window.sessionStorage.setItem(SESSION_KEY, secret);
    } else {
      window.sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface AuthContextValue {
  isAuthenticated: boolean;
  api: ApiClient;
  login: (secret: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [secret, setSecret] = useState<string | null>(() => readSessionSecret());

  const api = useMemo(() => createApiClient(() => secret), [secret]);

  const login = useCallback(async (candidateSecret: string) => {
    const trimmed = candidateSecret.trim();
    const probeClient = createApiClient(() => trimmed);
    await probeClient.listEvents();
    writeSessionSecret(trimmed);
    setSecret(trimmed);
  }, []);

  const logout = useCallback(() => {
    writeSessionSecret(null);
    setSecret(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      isAuthenticated: Boolean(secret),
      api,
      login,
      logout,
    }),
    [secret, api, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
