import { useState, useEffect, useCallback } from 'react';

export type UiThemeId = 'amethyst-cobalt' | 'amethyst-ivory';
export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedThemeMode = 'light' | 'dark';

export interface UiThemeDefinition {
  id: UiThemeId;
  name: string;
  subtitle: string;
  badge: string;
  isLight: boolean;
  preview: {
    outerBg: string;
    sidebarBg: string;
    cardBg: string;
    cardBorder: string;
    accentPrimary: string;
    accentSecondary: string;
    textMain: string;
    textMuted: string;
    bars: [string, string, string];
  };
}

export const UI_THEME_STORAGE_KEY = 'examflow_ui_theme_preview';
export const THEME_PREFERENCE_STORAGE_KEY = 'examflow_theme_preference_v1';
export const UI_THEME_CHANGE_EVENT = 'examflow:ui-theme-change';

export const UI_THEME_TEMPLATES: UiThemeDefinition[] = [
  {
    id: 'amethyst-cobalt',
    name: 'Amethyst Midnight Dark',
    subtitle: 'Deep obsidian indigo canvas with luminous amethyst violet accents',
    badge: 'Dark Mode',
    isLight: false,
    preview: {
      outerBg: 'linear-gradient(135deg, #07081B 0%, #0B0E29 55%, #13113C 100%)',
      sidebarBg: '#0A0D27',
      cardBg: '#0E1132',
      cardBorder: 'rgba(168, 85, 247, 0.34)',
      accentPrimary: '#7C3AED',
      accentSecondary: '#22D3EE',
      textMain: '#F8FAFC',
      textMuted: '#A5B4FC',
      bars: ['#8B5CF6', '#A855F7', '#22D3EE'],
    },
  },
  {
    id: 'amethyst-ivory',
    name: 'Crisp Ivory Light',
    subtitle: 'Warm ivory and slate academic surfaces with amethyst violet accents',
    badge: 'Light Mode',
    isLight: true,
    preview: {
      outerBg: 'linear-gradient(135deg, #FAF9F7 0%, #F3F1EC 60%, #EFEBF8 100%)',
      sidebarBg: '#FFFFFF',
      cardBg: '#FFFFFF',
      cardBorder: '#E4E1DA',
      accentPrimary: '#7C3AED',
      accentSecondary: '#0E7490',
      textMain: '#0F172A',
      textMuted: '#475569',
      bars: ['#7C3AED', '#6D28D9', '#0E7490'],
    },
  },
];

export const DEFAULT_UI_THEME: UiThemeId = 'amethyst-cobalt';
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';

export function getSystemColorScheme(): ResolvedThemeMode {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  return 'dark';
}

export function normalizeThemePreference(
  raw?: string | null
): ThemePreference {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'light' || clean === 'amethyst-ivory') return 'light';
  if (clean === 'dark' || clean === 'amethyst-cobalt') return 'dark';
  return 'system';
}

export function resolveThemeMode(
  preference: ThemePreference = 'system'
): ResolvedThemeMode {
  if (preference === 'light') return 'light';
  if (preference === 'dark') return 'dark';
  return getSystemColorScheme();
}

export function resolveUiTheme(themeId?: string | null): UiThemeDefinition {
  if (themeId === 'amethyst-ivory' || themeId === 'light') {
    return UI_THEME_TEMPLATES[1];
  }
  if (themeId === 'amethyst-cobalt' || themeId === 'dark') {
    return UI_THEME_TEMPLATES[0];
  }
  const mode = getSystemColorScheme();
  return mode === 'light' ? UI_THEME_TEMPLATES[1] : UI_THEME_TEMPLATES[0];
}

export function getStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return DEFAULT_THEME_PREFERENCE;
  try {
    const stored = window.localStorage.getItem(THEME_PREFERENCE_STORAGE_KEY);
    if (stored === 'system' || stored === 'light' || stored === 'dark') {
      return stored;
    }
  } catch {
    // ignore storage access restrictions
  }
  return DEFAULT_THEME_PREFERENCE;
}

export function getStoredUiTheme(): UiThemeId {
  const mode = resolveThemeMode(getStoredThemePreference());
  return mode === 'light' ? 'amethyst-ivory' : 'amethyst-cobalt';
}

export function applyThemePreferenceToDocument(
  preference?: ThemePreference
): { preference: ThemePreference; resolvedMode: ResolvedThemeMode; theme: UiThemeDefinition } {
  const pref = preference ?? getStoredThemePreference();
  const resolvedMode = resolveThemeMode(pref);
  const theme =
    resolvedMode === 'light' ? UI_THEME_TEMPLATES[1] : UI_THEME_TEMPLATES[0];

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-ui-theme', theme.id);
    root.setAttribute('data-theme-mode', resolvedMode);
    root.setAttribute('data-theme-preference', pref);
    if (resolvedMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }

  return { preference: pref, resolvedMode, theme };
}

export function applyUiThemeToDocument(themeId?: UiThemeId): UiThemeDefinition {
  if (themeId === 'amethyst-ivory') {
    return applyThemePreferenceToDocument('light').theme;
  }
  if (themeId === 'amethyst-cobalt') {
    return applyThemePreferenceToDocument('dark').theme;
  }
  return applyThemePreferenceToDocument(getStoredThemePreference()).theme;
}

export function saveThemePreference(preference: ThemePreference): {
  preference: ThemePreference;
  resolvedMode: ResolvedThemeMode;
  theme: UiThemeDefinition;
} {
  const normalized = normalizeThemePreference(preference);
  const result = applyThemePreferenceToDocument(normalized);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, normalized);
      window.localStorage.setItem(UI_THEME_STORAGE_KEY, result.theme.id);
    } catch {
      // Ignore storage write restrictions
    }
    window.dispatchEvent(
      new CustomEvent(UI_THEME_CHANGE_EVENT, {
        detail: {
          preference: normalized,
          resolvedMode: result.resolvedMode,
          themeId: result.theme.id,
        },
      })
    );
  }
  return result;
}

export function saveStoredUiTheme(themeId?: UiThemeId): UiThemeDefinition {
  const pref: ThemePreference =
    themeId === 'amethyst-ivory'
      ? 'light'
      : themeId === 'amethyst-cobalt'
        ? 'dark'
        : 'system';
  return saveThemePreference(pref).theme;
}

export function toggleLightDarkMode(): {
  preference: ThemePreference;
  resolvedMode: ResolvedThemeMode;
  theme: UiThemeDefinition;
} {
  const currentResolved = resolveThemeMode(getStoredThemePreference());
  const next: ThemePreference = currentResolved === 'dark' ? 'light' : 'dark';
  return saveThemePreference(next);
}

/**
 * React hook subscribing to ExamFlow's Light/Dark/System theme state.
 * Synchronizes across components, OS color-scheme changes, and open browser tabs.
 */
export function useThemeMode() {
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    getStoredThemePreference()
  );
  const [resolvedMode, setResolvedMode] = useState<ResolvedThemeMode>(() =>
    resolveThemeMode(getStoredThemePreference())
  );

  useEffect(() => {
    const syncNow = () => {
      const pref = getStoredThemePreference();
      const applied = applyThemePreferenceToDocument(pref);
      setPreferenceState(applied.preference);
      setResolvedMode(applied.resolvedMode);
    };

    syncNow();

    const handleCustomChange = () => syncNow();
    const handleStorageChange = (e: StorageEvent) => {
      if (
        e.key === THEME_PREFERENCE_STORAGE_KEY ||
        e.key === UI_THEME_STORAGE_KEY
      ) {
        syncNow();
      }
    };

    window.addEventListener(UI_THEME_CHANGE_EVENT, handleCustomChange);
    window.addEventListener('storage', handleStorageChange);

    let mql: MediaQueryList | null = null;
    const handleMediaChange = () => {
      if (getStoredThemePreference() === 'system') {
        syncNow();
      }
    };
    if (typeof window.matchMedia === 'function') {
      mql = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handleMediaChange);
      } else if (typeof (mql as any).addListener === 'function') {
        (mql as any).addListener(handleMediaChange);
      }
    }

    return () => {
      window.removeEventListener(UI_THEME_CHANGE_EVENT, handleCustomChange);
      window.removeEventListener('storage', handleStorageChange);
      if (mql) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', handleMediaChange);
        } else if (typeof (mql as any).removeListener === 'function') {
          (mql as any).removeListener(handleMediaChange);
        }
      }
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    const res = saveThemePreference(next);
    setPreferenceState(res.preference);
    setResolvedMode(res.resolvedMode);
  }, []);

  const toggleMode = useCallback(() => {
    const res = toggleLightDarkMode();
    setPreferenceState(res.preference);
    setResolvedMode(res.resolvedMode);
  }, []);

  return {
    preference,
    resolvedMode,
    isDarkMode: resolvedMode === 'dark',
    setPreference,
    toggleMode,
  };
}
