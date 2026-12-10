import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch } from '../lib/api';
import { MePayload, UserRole } from '../types';

interface AuthContextValue {
  firebaseUser: User | null;
  me: MePayload | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  switchRole: (role: UserRole) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseUser: null,
  me: null,
  loading: true,
  authError: null,
  signInWithGoogle: async () => false,
  logout: async () => {},
  refreshMe: async () => {},
  switchRole: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [me, setMe] = useState<MePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshMe = useCallback(async () => {
    if (!auth.currentUser) {
      setMe(null);
      return;
    }
    try {
      const payload = await apiFetch<MePayload>('/api/me');
      setMe(payload);
    } catch (err: any) {
      console.error('Failed to sync user profile:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await refreshMe();
      } else {
        setMe(null);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [refreshMe]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      await refreshMe();
      return true;
    } catch (err: any) {
      setAuthError(err?.message || 'Google Sign-In failed. Please allow popups and try again.');
      return false;
    }
  };

  const logout = async () => {
    await signOut(auth);
    setMe(null);
  };

  const switchRole = async (role: UserRole) => {
    if (!auth.currentUser) return;
    await apiFetch('/api/me/profile', {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    await refreshMe();
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        me,
        loading,
        authError,
        signInWithGoogle,
        logout,
        refreshMe,
        switchRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  return useContext(AuthContext);
}
