// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { useUnsavedChangesWarning } from '../src/hooks/use-unsaved-changes-warning';
afterEach(cleanup);
const leave = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
it('asks before leaving only while changes are unsaved', () => {
  const { rerender, unmount } = renderHook(({ active }) => useUnsavedChangesWarning(active), {
    initialProps: { active: false },
  });
  expect(leave()).toBe(false);
  rerender({ active: true });
  expect(leave()).toBe(true);
  rerender({ active: false });
  expect(leave()).toBe(false);
  rerender({ active: true });
  unmount();
  expect(leave()).toBe(false);
});
