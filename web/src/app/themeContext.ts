import { type ResolvedTheme, type ThemeMode } from '@lib/theme';
import { createContext, useContext } from 'react';

export interface ThemeContextValue {
  /** The user's stored preference — `system` means "follow the OS". */
  mode: ThemeMode;
  /** The actual light/dark value in effect right now. */
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
}

/** Kept apart from `ThemeProvider` so that file exports only a component (fast refresh). */
export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
