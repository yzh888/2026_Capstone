import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authApi } from '../api/auth';
import { configureTokenStore, refreshSession } from '../api/client';
import { clearTokens, readTokens, writeSession } from './storage';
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

  const clear = useCallback(() => { clearTokens(); setTokens(null); setUser(null); }, []);
  const applySession = useCallback((session: AuthSession) => { writeSession(session); setTokens(session.tokens); setUser(session.user); }, []);

  useEffect(() => {
    configureTokenStore({
      getAccessToken: () => readTokens()?.accessToken ?? null,
      getRefreshToken: () => readTokens()?.refreshToken ?? null,
      setSession: applySession,
      clear,
    });
  }, [applySession, clear]);

  const loadCurrentUser = useCallback(async () => {
    const response = await authApi.me();
    setUser(response.user);
    const latest = readTokens();
    if (latest) setTokens(latest);
    return response.user;
  }, []);

  useEffect(() => {
    let active = true;

    (async () => {

      if (
        window.location.pathname === OAUTH_CALLBACK_PATH
      ){
        if (active) {setIsLoading(false); }
        return;
      }
      
      if (!readTokens()) { if (active) setIsLoading(false); return; }
      try { await loadCurrentUser(); } catch { if (active) clear(); }
      finally { if (active) setIsLoading(false); }
    })();

    return () => { active = false; };
  }, [clear, loadCurrentUser]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      const session = await authApi.login(payload); 
      applySession(session); 
      return session.user; 
    }, [applySession]
  );

  const register = useCallback(
    async (payload: RegisterRequest) => { 
      const session = await authApi.register(payload); 
      applySession(session); 
      return session.user; 
    }, 
    [applySession]
  );

  const refresh = useCallback(async () => { 
    const session = await refreshSession(); 
    applySession(session); return session.user; 
  }, 
  [applySession]
  );

  const logout = useCallback(async () => {
    const refreshToken = readTokens()?.refreshToken;
    try { if (refreshToken) await authApi.logout(refreshToken); } finally { clear(); }
  }, 
  [clear]
  );

  const value = useMemo<AuthContextValue>(() => ({
    user, accessToken: tokens?.accessToken ?? null, isAuthenticated: Boolean(user && tokens?.accessToken), isLoading,
    login, register, logout, refresh, loadCurrentUser, updateUser: setUser,
  }), [user, tokens, isLoading, login, register, logout, refresh, loadCurrentUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
