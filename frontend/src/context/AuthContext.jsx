import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as authApi from '../api/auth';
import { setAuthFailureHandler, tokenStore } from '../api/axios';
import { STORAGE_KEYS } from '../constants';

const AuthContext = createContext(null);

const readStoredUser = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.user);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const storeUser = (user) => {
  try {
    if (user) localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
    else localStorage.removeItem(STORAGE_KEYS.user);
  } catch {
    /* localStorage không dùng được */
  }
};

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(readStoredUser);
  const [profileId, setProfileId] = useState(null);
  const [companyId, setCompanyId] = useState(null);
  // Có token thì phải xác minh với /auth/me trước khi quyết định chuyển hướng
  const [initializing, setInitializing] = useState(() => !!tokenStore.getAccess());

  const clearSession = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setProfileId(null);
    setCompanyId(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setAuthFailureHandler(clearSession);
  }, [clearSession]);

  useEffect(() => {
    if (!tokenStore.getAccess()) return undefined;
    let active = true;
    authApi
      .getMe()
      .then((data) => {
        if (!active) return;
        setUser(data.user);
        storeUser(data.user);
        setProfileId(data.profileId || null);
        setCompanyId(data.companyId || null);
      })
      .catch((err) => {
        // 401 đã được interceptor xử lý (refresh/đăng xuất); lỗi mạng thì giữ phiên cũ
        if (active && err?.response && [401, 403].includes(err.response.status)) clearSession();
      })
      .finally(() => active && setInitializing(false));
    return () => {
      active = false;
    };
  }, [clearSession]);

  const applySession = useCallback((data) => {
    tokenStore.set(data.accessToken, data.refreshToken);
    setUser(data.user);
    storeUser(data.user);
    return data.user;
  }, []);

  const login = useCallback(
    async (credentials) => {
      const data = await authApi.login(credentials);
      queryClient.clear();
      return applySession(data);
    },
    [applySession, queryClient],
  );

  const adminLogin = useCallback(
    async (credentials) => {
      const data = await authApi.adminLogin(credentials);
      queryClient.clear();
      return applySession(data);
    },
    [applySession, queryClient],
  );

  const register = useCallback(
    async (payload) => {
      const data = await authApi.register(payload);
      queryClient.clear();
      return applySession(data);
    },
    [applySession, queryClient],
  );

  const googleLogin = useCallback(
    async (credential, role, acceptTerms) => {
      const data = await authApi.googleLogin(credential, role, acceptTerms);
      queryClient.clear();
      return applySession(data);
    },
    [applySession, queryClient],
  );

  // Gọi lại /auth/me sau khi xác minh email / điện thoại để cập nhật cờ emailVerified, phoneVerified, phone
  const refreshUser = useCallback(async () => {
    const data = await authApi.getMe();
    setUser(data.user);
    storeUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = tokenStore.getRefresh();
    try {
      if (refreshToken) await authApi.logout(refreshToken);
    } catch {
      /* vẫn đăng xuất cục bộ */
    }
    clearSession();
  }, [clearSession]);

  // v1.16: thu hồi mọi refresh token rồi đăng xuất cục bộ; lỗi mạng thì ném ra để trang báo, không đăng xuất giả
  const logoutAll = useCallback(async () => {
    await authApi.logoutAll();
    clearSession();
  }, [clearSession]);

  const value = useMemo(
    () => ({
      user,
      profileId,
      companyId,
      role: user?.role || null,
      isAuthenticated: !!user,
      initializing,
      login,
      adminLogin,
      register,
      googleLogin,
      logout,
      logoutAll,
      clearLocalSession: clearSession,
      refreshUser,
    }),
    [user, profileId, companyId, initializing, login, adminLogin, register, googleLogin, logout, logoutAll, clearSession, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider');
  return ctx;
}
