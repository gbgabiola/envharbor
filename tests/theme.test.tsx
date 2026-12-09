// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { ThemeProvider, useTheme } from '../src/components/theme-provider';
let frames: FrameRequestCallback[];
beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = '';
  frames = [];
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => {
  cleanup();
  document.documentElement.className = '';
  vi.unstubAllGlobals();
});
function Switch() {
  const { setTheme } = useTheme();
  return <button onClick={() => setTheme('dark')}>Use dark</button>;
}
it('applies final theme colors before enabling color transitions again', () => {
  render(
    <ThemeProvider>
      <Switch />
    </ThemeProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use dark' }));
  expect(document.documentElement.classList.contains('dark')).toBe(true);
  expect(document.documentElement.classList.contains('theme-switching')).toBe(true);
  act(() => frames.shift()!(0));
  expect(document.documentElement.classList.contains('theme-switching')).toBe(true);
  act(() => frames.shift()!(0));
  expect(document.documentElement.classList.contains('theme-switching')).toBe(false);
});
it('cleans up a pending theme transition on unmount', () => {
  const { unmount } = render(
    <ThemeProvider>
      <Switch />
    </ThemeProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use dark' }));
  unmount();
  expect(cancelAnimationFrame).toHaveBeenCalled();
  expect(document.documentElement.classList.contains('theme-switching')).toBe(false);
});
