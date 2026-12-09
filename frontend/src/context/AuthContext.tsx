import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi, AuthUser } from '../services/api';

interface PendingChallengeState {
  challengeId: string;
  maskedEmail: string;
  portal: 'user' | 'admin';
  otpExpiresAt?: string;
  otpRemainingSeconds?: number;
  resendCooldownSeconds?: number;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  pendingChallenge: PendingChallengeState | null;
  setPendingChallenge: (state: PendingChallengeState | null) => void;
  refreshUser: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<AuthUser | null>>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingChallenge, setPendingChallenge] = useState<PendingChallengeState | null>(() => {
    try {
      const saved = localStorage.getItem('aegisqr_pending_challenge');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const updatePendingChallenge = useCallback((state: PendingChallengeState | null) => {
    setPendingChallenge(state);
    try {
      if (state) {
        localStorage.setItem('aegisqr_pending_challenge', JSON.stringify(state));
      } else {
        localStorage.removeItem('aegisqr_pending_challenge');
        localStorage.removeItem('aegisqr_active_qr');
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const me = await authApi.me();
      setUser(me);
      return me;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      updatePendingChallenge(null);
    }
  }, [updatePendingChallenge]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        pendingChallenge,
        setPendingChallenge: updatePendingChallenge,
        refreshUser,
        logout,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
