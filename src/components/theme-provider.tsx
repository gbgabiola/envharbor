import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
type Theme = 'system' | 'light' | 'dark';
const ThemeContext = createContext<{ theme: Theme; setTheme: (value: Theme) => void }>({
  theme: 'system',
  setTheme: () => {},
});
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const stored = localStorage.getItem('envharbor-theme');
      return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch {
      return 'system';
    }
  });
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const root = document.documentElement;
    let frame: number | undefined;
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches);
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
