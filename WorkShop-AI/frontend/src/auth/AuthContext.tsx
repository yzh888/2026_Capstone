import { clearComparisonSession } from '../utils/searchComparison';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { authApi } from '../api/auth';
import { clearApiCache, configureTokenStore, refreshSession } from '../api/client';
import { clearTokens, readTokens, writeSession } from './storage';
import { TranslatableError } from '../utils/errors';
import type { AuthSession, LoginRequest, RegisterRequest, User } from '../types/api';

const OAUTH_CALLBACK_PATH = '/auth/callback';

interface AuthContextValue {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login(payload: LoginRequest): Promise<User>;
  register(payload: RegisterRequest): Promise<User>;
  logout(): Promise<void>;
  refresh(): Promise<User>;
  loadCurrentUser(): Promise<User>;
  updateUser(user: User): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [tokens, setTokens] = useState(() => readTokens());
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const sessionRevision = useRef(0);
  const currentUser = useRef<User | null>(null);

  const clear = useCallback(() => { clearComparisonSession(); sessionRevision.current++; currentUser.current = null; clearApiCache(); clearTokens(); setTokens(null); setUser(null); }, []);
  const applySession = useCallback((session: AuthSession) => { if (currentUser.current?.id !== session.user.id) clearComparisonSession(); writeSession(session); currentUser.current = session.user; setTokens(session.tokens); setUser(session.user); }, []);

  useEffect(() => {
    configureTokenStore({
      getAccessToken: () => readTokens()?.accessToken ?? null,
      getRefreshToken: () => readTokens()?.refreshToken ?? null,
      setSession: applySession,
      clear,
    });
  }, [applySession, clear]);

  const loadCurrentUser = useCallback(async () => {
    const revision = sessionRevision.current;
    const response = await authApi.me();
    if (revision !== sessionRevision.current) throw new TranslatableError('auth.accountChanged');
    currentUser.current = response.user;
    setUser(response.user);
    const latest = readTokens();
    if (latest) setTokens(latest);
    return response.user;
  }, []);

  useEffect(() => {
    let active = true;
    const revision = sessionRevision.current;

    (async () => {

      if (
        window.location.pathname === OAUTH_CALLBACK_PATH
      ){
        if (active) {setIsLoading(false); }
        return;
      }

      if (!readTokens()) { if (active) setIsLoading(false); return; }
      try { await loadCurrentUser(); } catch { if (active && revision === sessionRevision.current) clear(); }
      finally { if (active) setIsLoading(false); }
    })();

    return () => { active = false; };
  }, [clear, loadCurrentUser]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      clear();
      const revision = sessionRevision.current;
      const session = await authApi.login(payload);
      if (revision !== sessionRevision.current) throw new TranslatableError('auth.signInSuperseded');
      applySession(session);
      return session.user;
    }, [applySession, clear]
  );

  const register = useCallback(
    async (payload: RegisterRequest) => {
      clear();
      const revision = sessionRevision.current;
      const session = await authApi.register(payload);
      if (revision !== sessionRevision.current) throw new TranslatableError('auth.signInSuperseded');
      applySession(session);
      return session.user;
    },
    [applySession, clear]
  );

  const refresh = useCallback(async () => {
    const session = await refreshSession();
    return session.user;
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = readTokens()?.refreshToken;
    clear();
    if (refreshToken) await authApi.logout(refreshToken);
  },
  [clear]
  );

  const updateUser = useCallback((nextUser: User) => {
    // A delayed profile response must not replace a newly signed-in account.
    if (currentUser.current?.id !== nextUser.id) return;
    currentUser.current = nextUser; setUser(nextUser);
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    user, accessToken: tokens?.accessToken ?? null, isAuthenticated: Boolean(user && tokens?.accessToken), isLoading,
    login, register, logout, refresh, loadCurrentUser, updateUser,
  }), [user, tokens, isLoading, login, register, logout, refresh, loadCurrentUser, updateUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
