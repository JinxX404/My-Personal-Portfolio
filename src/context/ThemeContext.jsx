import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { safeGetItem, safeSetItem } from '../lib/safeStorage.mjs';

const ThemeContext = createContext();
const THEME_STORAGE_KEY = 'portfolio-theme-preference';

const getInitialTheme = () => {
  if (typeof window === 'undefined') return 'dark';

  // Blocked storage throws on access; fall back to the OS preference (#130).
  const storedTheme = safeGetItem(THEME_STORAGE_KEY);
  if (storedTheme === 'light' || storedTheme === 'dark') {
    return storedTheme;
  }

  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

export const ThemeProvider = ({ children }) => {
  const [theme, setThemeState] = useState(getInitialTheme);
  const setTheme = useCallback((next) => {
    setThemeState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      safeSetItem(THEME_STORAGE_KEY, value);
      return value;
    });
  }, []);

  const applyTheme = useCallback((nextTheme) => {
    const root = window.document.documentElement;

    if (nextTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    // Match the browser UI (mobile address bar) to the chosen theme, not just the OS one.
    const color = nextTheme === 'dark' ? '#0F0F0E' : '#EDEBE5';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', color);
    });
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme, applyTheme]);

  const value = useMemo(() => ({
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme: () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark')),
  }), [theme]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }

  return context;
};
