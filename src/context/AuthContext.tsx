import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import {
  ApiClientError,
  fetchCurrentUser,
  loginWithCredentials,
  logoutSession,
  registerStudentAccount,
  submitAdminBootstrap,
} from '../services/api.ts';
import type { AuthUser, UserRole } from '../types/api.ts';

interface AuthContextValue {
  // Opaque 256-bit Bearer token stored strictly in React memory (never localStorage/sessionStorage).
  token: string | null;
  user: AuthUser | null;
  sessionId: number | null;
  sessionExpiresAt: string | null;
  isAuthenticated: boolean;
  login: (
    payload: { email: string; password: string },
    options?: { requireRole?: UserRole },
  ) => Promise<AuthUser>;
  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    department?: string;
    graduationYear?: string;
  }) => Promise<AuthUser>;
  bootstrapAdmin: (
    payload: { fullName: string; email: string; password: string; department?: string },
    bootstrapKey: string,
  ) => Promise<AuthUser>;
  refreshSession: () => Promise<boolean>;
  logout: () => Promise<void>;
  clearLocalSession: () => void;
}

export function shouldClearSessionOnRefreshError(error: unknown): boolean {
  return error instanceof ApiClientError && error.status === 401;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);

  const clearLocalSession = useCallback(() => {
    setToken(null);
    setUser(null);
    setSessionId(null);
    setSessionExpiresAt(null);
  }, []);

  const applySession = useCallback(
    async (nextToken: string, nextUser: AuthUser, nextExpiresAt: string) => {
      setToken(nextToken);
      setUser(nextUser);
      setSessionExpiresAt(nextExpiresAt);
      try {
        const me = await fetchCurrentUser(nextToken);
        setUser(me.user);
        setSessionId(me.session.id);
        setSessionExpiresAt(me.session.expiresAt);
      } catch {
        // Keep issued session values if follow-up verification had a transient issue
      }
    },
    [],
  );

  const login = useCallback(
    async (
      payload: { email: string; password: string },
      options?: { requireRole?: UserRole },
    ) => {
      const result = await loginWithCredentials(payload);
      if (options?.requireRole && result.user.role !== options.requireRole) {
        try {
          await logoutSession(result.token);
        } catch {
          // Best-effort revocation of mismatched session token
        }
        throw new ApiClientError(
          'This account does not have Administrator privileges. Please use the Sign In tab.',
          403,
          'ROLE_MISMATCH',
        );
      }
      await applySession(result.token, result.user, result.expiresAt);
      return result.user;
    },
    [applySession],
  );

  const register = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      department?: string;
      graduationYear?: string;
    }) => {
      const result = await registerStudentAccount(payload);
      await applySession(result.token, result.user, result.expiresAt);
      return result.user;
    },
    [applySession],
  );

  const bootstrapAdmin = useCallback(
    async (
      payload: { fullName: string; email: string; password: string; department?: string },
      bootstrapKey: string,
    ) => {
      const result = await submitAdminBootstrap(payload, bootstrapKey);
      await applySession(result.token, result.user, result.expiresAt);
      return result.user;
    },
    [applySession],
  );

  const refreshSession = useCallback(async (): Promise<boolean> => {
    if (!token) return false;
    try {
      const me = await fetchCurrentUser(token);
      setUser(me.user);
      setSessionId(me.session.id);
      setSessionExpiresAt(me.session.expiresAt);
      return true;
    } catch (error) {
      if (shouldClearSessionOnRefreshError(error)) {
        clearLocalSession();
      }
      return false;
    }
  }, [token, clearLocalSession]);

  const logout = useCallback(async () => {
    const activeToken = token;
    clearLocalSession();
    if (activeToken) {
      try {
        await logoutSession(activeToken);
      } catch {
        // Session may already be expired or revoked server-side
      }
    }
  }, [token, clearLocalSession]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        sessionId,
        sessionExpiresAt,
        isAuthenticated: Boolean(token && user),
        login,
        register,
        bootstrapAdmin,
        refreshSession,
        logout,
        clearLocalSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
