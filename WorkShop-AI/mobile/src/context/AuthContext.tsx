import { clearComparisonSession } from '../utils/searchComparison';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { authApi, configureApiTokenStore, createProvider, restoreSession } from '@/src/api/client';
import { clearTokens, readTokens, writeTokens } from '@/src/storage/authStorage';
import type { AuthSession, LoginRequest, RegisterRequest, RegistrationRole, User } from '@/src/types/auth';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  loading: boolean;

  login(payload: LoginRequest): Promise<void>;
  loginWithGoogle(idToken: string): Promise<void>;
  register(
    payload: RegisterRequest,
    role: RegistrationRole,
    businessName?: string,
  ): Promise<void>;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const sessionRef = useRef<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const applySession = useCallback(async (next: AuthSession) => { if (sessionRef.current?.user.id !== next.user.id) clearComparisonSession();
    sessionRef.current = next;
    await writeTokens(next.tokens);
    setSession(next);
  }, []);
  const clearSession = useCallback(async () => { clearComparisonSession();
    sessionRef.current = null;
    await clearTokens();
    setSession(null);
  }, []);
  useEffect(() => {
    configureApiTokenStore({
      getAccountId: () => sessionRef.current?.user.id ?? null,
      getTokens: () => sessionRef.current?.tokens ?? null,
      setSession: applySession,
      clear: clearSession,
    });
  }, [applySession, clearSession]);
  useEffect(() => {
    let active = true;
    (async () => {
      const stored = await readTokens();
      if (!stored) return;
      try { const restored = await restoreSession(stored); if (active) await applySession(restored); }
      catch { await clearSession(); }
    })().finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [applySession, clearSession]);
  const login = useCallback(async (payload: LoginRequest) => applySession(await authApi.login(payload)), [applySession]);

  const loginWithGoogle = useCallback(
    async (idToken: string) => {
      const nextSession = await authApi.googleMobile(idToken);
      await applySession(nextSession);
    },
    [applySession],
  );

  const register = useCallback(async (payload: RegisterRequest, role: RegistrationRole, businessName?: string) => {
    const baseSession = await authApi.register(payload);
    if (role === 'customer') { await applySession(baseSession); return; }
    await createProvider(baseSession.tokens.accessToken, businessName!.trim());
    await applySession(await authApi.refresh(baseSession.tokens.refreshToken));
  }, [applySession]);
  const logout = useCallback(async () => {
    const refreshToken = session?.tokens.refreshToken;
    try { if (refreshToken) await authApi.logout(refreshToken); }
    finally { await clearSession(); }
  }, [clearSession, session]);
  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      token: session?.tokens.accessToken ?? null,
      isAuthenticated: Boolean(
        session?.user && session.tokens.accessToken,
      ),
      loading,
      login,
      loginWithGoogle,
      register,
      logout,
    }),
    [
      session,
      loading,
      login,
      loginWithGoogle,
      register,
      logout,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error('useAuth must be used within AuthProvider.'); return context; }
