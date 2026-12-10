import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { signOut } from '../api';

const AuthContext = createContext(null);

const isTokenExpired = (token) => {
  if (!token || typeof token !== 'string') return true;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (payload?.exp && Date.now() >= payload.exp * 1000) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
};

const clearStaleSessionStorage = () => {
  localStorage.removeItem('profile');
  localStorage.removeItem('cart');
  localStorage.removeItem('fc_selected_address');
  localStorage.removeItem('fc_saved_addresses');
};

const readStoredProfile = () => {
  try {
    const stored = localStorage.getItem('profile');
    if (!stored) return null;
    const parsed = JSON.parse(stored);
    if (!parsed?.token || isTokenExpired(parsed.token)) {
      clearStaleSessionStorage();
      return null;
    }
    return parsed;
  } catch {
    clearStaleSessionStorage();
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(readStoredProfile);

  const clearLocalSession = useCallback(() => {
    localStorage.removeItem('profile');
    localStorage.removeItem('cart');
    localStorage.removeItem('fc_selected_address');
    localStorage.removeItem('fc_saved_addresses');
    try {
      sessionStorage.clear();
    } catch {
      // ignore storage restrictions
    }
    setUser(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fc:logout'));
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await signOut();
    } catch {
      // Clear local session regardless of server state
    }
    clearLocalSession();
  }, [clearLocalSession]);

  useEffect(() => {
    const handleStorageChange = (e) => {
      if (e.key === 'profile') {
        setUser(readStoredProfile());
      }
    };

    const handleUnauthorized = () => {
      clearLocalSession();
    };

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('fc:unauthorized', handleUnauthorized);

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('fc:unauthorized', handleUnauthorized);
    };
  }, [clearLocalSession]);

  const login = useCallback((authData) => {
    if (!authData) return;
    const prevRaw = localStorage.getItem('profile');
    let prevId;
    try {
      prevId = prevRaw ? JSON.parse(prevRaw)?.result?._id : null;
    } catch {
      prevId = null;
    }
    const nextId = authData?.result?._id || null;
    if (prevId && nextId && prevId !== nextId) {
      localStorage.removeItem('cart');
      localStorage.removeItem('fc_selected_address');
      localStorage.removeItem('fc_saved_addresses');
    }
    localStorage.setItem('profile', JSON.stringify(authData));
    setUser(authData);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fc:login', { detail: authData }));
    }
  }, []);

  const updateUser = useCallback((updatedUserData) => {
    setUser((prev) => {
      if (!prev) return null;
      const cleanData = { ...updatedUserData };
      const nextToken = cleanData.token || prev.token;
      delete cleanData.token;
      const newProfile = {
        ...prev,
        token: nextToken,
        result: {
          ...(prev.result || {}),
          ...cleanData
        }
      };
      localStorage.setItem('profile', JSON.stringify(newProfile));
      return newProfile;
    });
  }, []);

  const token = user?.token || null;
  const userResult = user?.result || user || null;
  const role = userResult?.role || 'customer';
  const isVerified = Boolean(userResult?.isVerified);
  const isAuthenticated = Boolean(token && userResult && !isTokenExpired(token));

  return (
    <AuthContext.Provider
      value={{
        user,
        userResult,
        token,
        role,
        isVerified,
        isAuthenticated,
        loading: false,
        login,
        logout,
        updateUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
