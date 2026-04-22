import React, { createContext, useContext, useState, useEffect } from 'react';
import { login as apiLogin, register as apiRegister, getMe } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [loading, setLoading] = useState(true);

  // Restore session from localStorage on mount
  useEffect(() => {
    const token = localStorage.getItem('hp_token');
    if (token) {
      getMe()
        .then(setUser)
        .catch(() => localStorage.removeItem('hp_token'))
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  async function login(email, password) {
    const { user: u, token } = await apiLogin(email, password);
    localStorage.setItem('hp_token', token);
    setUser(u);
    return u;
  }

  async function register(payload) {
    const { user: u, token } = await apiRegister(payload);
    localStorage.setItem('hp_token', token);
    setUser(u);
    return u;
  }

  function logout() {
    localStorage.removeItem('hp_token');
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
