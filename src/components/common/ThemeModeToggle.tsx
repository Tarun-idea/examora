import React from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import { ThemePreference, useThemeMode } from '../../utils/uiThemes.ts';

interface ThemeModeToggleProps {
  compact?: boolean;
  className?: string;
}

/**
 * Single-click accessible Light/Dark mode toggle placed across Welcome, Login,
 * Admin Portal, Student Portal, and Live Exam top bars.
 */
export const ThemeModeToggle: React.FC<ThemeModeToggleProps> = ({
  compact = false,
  className = '',
}) => {
  const { isDarkMode, preference, toggleMode } = useThemeMode();

  const label = isDarkMode ? 'Light' : 'Dark';
  const title = isDarkMode
    ? `Switch to Light Mode${preference === 'system' ? ' (currently Auto · Dark)' : ''}`
    : `Switch to Dark Mode${preference === 'system' ? ' (currently Auto · Light)' : ''}`;

  return (
    <button
      type="button"
      onClick={toggleMode}
      title={title}
      aria-label={title}
      aria-pressed={!isDarkMode}
      className={`inline-flex items-center justify-center gap-2 min-h-[40px] ${
        compact ? 'w-10 px-0' : 'px-3.5 py-2'
      } rounded-xl border border-slate-200 dark:border-purple-500/35 bg-white hover:bg-[#F3F1EC] dark:bg-[#131742] dark:hover:bg-[#1C215C] text-slate-700 hover:text-slate-900 dark:text-slate-100 dark:hover:text-white text-xs font-bold transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 ${className}`}
    >
      {isDarkMode ? (
        <Sun className="w-4 h-4 text-amber-400 shrink-0 transition-transform duration-150" />
      ) : (
        <Moon className="w-4 h-4 text-violet-600 shrink-0 transition-transform duration-150" />
      )}
      {!compact && <span className="hidden sm:inline">{label}</span>}
    </button>
  );
};

/**
 * Three-way System / Light / Dark segmented control for Admin Settings.
 */
export const ThemePreferenceSelector: React.FC<{ className?: string }> = ({
  className = '',
}) => {
  const { preference, resolvedMode, setPreference } = useThemeMode();

  const options: {
    id: ThemePreference;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'system',
      label: 'System Auto',
      description: `Matches device (${resolvedMode === 'dark' ? 'Dark' : 'Light'})`,
      icon: Monitor,
    },
    {
      id: 'light',
      label: 'Light Mode',
      description: 'Crisp ivory & slate',
      icon: Sun,
    },
    {
      id: 'dark',
      label: 'Dark Mode',
      description: 'Amethyst midnight',
      icon: Moon,
    },
  ];

  return (
    <div
      role="radiogroup"
      aria-label="Interface Theme Mode"
      className={`grid grid-cols-1 sm:grid-cols-3 gap-2.5 ${className}`}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = preference === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setPreference(opt.id)}
            className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 ${
              active
                ? 'bg-violet-50 dark:bg-violet-500/20 border-violet-600 dark:border-violet-400 text-slate-900 dark:text-white'
                : 'bg-[#FAF9F7] dark:bg-[#0A0D27] border-[#E4E1DA] dark:border-purple-500/25 text-slate-700 dark:text-slate-300 hover:bg-[#F3F1EC] dark:hover:bg-[#141842]'
            }`}
          >
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                active
                  ? 'bg-violet-600 text-white'
                  : 'bg-white dark:bg-[#141842] text-slate-600 dark:text-slate-300 border border-[#E4E1DA] dark:border-purple-500/25'
              }`}
            >
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{opt.label}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {opt.description}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};
