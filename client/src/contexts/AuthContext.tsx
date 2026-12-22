import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LoginRequest, PublicUser, SignupRequest } from '../types';
import {
  clearStoredToken,
  fetchCurrentUserApi,
  getStoredToken,
  loginApi,
  setStoredToken,
  signupApi,
} from '../services/auth.service';
import { AuthContext, type AuthContextValue } from './auth-context';

interface AuthProviderProps {
  children: React.ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<PublicUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  const logout = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    let active = true;
    const storedToken = getStoredToken();

    if (!storedToken) {
      setIsLoading(false);
      return;
    }

    fetchCurrentUserApi(storedToken)
      .then((profile) => {
        if (!active) return;
        setToken(storedToken);
        setUser(profile.user);
      })
      .catch(() => {
        if (!active) return;
        clearStoredToken();
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (!active) return;
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (payload: LoginRequest) => {
    const response = await loginApi(payload);
    setStoredToken(response.token);
    setToken(response.token);
    setUser(response.user);
  }, []);

  const signup = useCallback(async (payload: SignupRequest) => {
    const response = await signupApi(payload);
    setStoredToken(response.token);
    setToken(response.token);
    setUser(response.user);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(user && token),
      isLoading,
      login,
      signup,
      logout,
    }),
    [user, token, isLoading, login, signup, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
