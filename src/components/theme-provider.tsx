import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
type Theme = 'system' | 'light' | 'dark';
const ThemeContext = createContext<{ theme: Theme; setTheme: (value: Theme) => void }>({
  theme: 'system',
  setTheme: () => {},
});
const darkScheme = '(prefers-color-scheme: dark)';
function storedTheme(): Theme {
  try {
    const stored = localStorage.getItem('envharbor-theme');
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}
function isDark(theme: Theme, media: MediaQueryList) {
  return theme === 'dark' || (theme === 'system' && media.matches);
}
/** Applies the saved theme before the first render so a dark theme never paints light first. */
export function applyInitialTheme() {
  document.documentElement.classList.toggle('dark', isDark(storedTheme(), matchMedia(darkScheme)));
}
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(storedTheme);
  useEffect(() => {
    const media = matchMedia(darkScheme);
    const root = document.documentElement;
    let frame: number | undefined;
    const apply = () => {
      const dark = isDark(theme, media);
      if (root.classList.contains('dark') === dark) return;
      if (frame !== undefined) cancelAnimationFrame(frame);
      root.classList.add('theme-switching');
      root.classList.toggle('dark', dark);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => root.classList.remove('theme-switching'));
      });
    };
    apply();
    media.addEventListener('change', apply);
    try {
      localStorage.setItem('envharbor-theme', theme);
    } catch {
      /* Preferences remain usable in memory. */
    }
    return () => {
      media.removeEventListener('change', apply);
      if (frame !== undefined) cancelAnimationFrame(frame);
      root.classList.remove('theme-switching');
    };
  }, [theme]);
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}
export function useTheme() {
  return useContext(ThemeContext);
}
