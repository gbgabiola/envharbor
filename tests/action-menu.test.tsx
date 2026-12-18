// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionMenu } from '../src/components/ui/action-menu';
afterEach(cleanup);
function show(onRename = vi.fn()) {
  render(
    <>
      <ActionMenu
        label="Environment actions"
        items={[
          { label: 'Rename environment', icon: null, onSelect: onRename },
          { label: 'Delete environment', icon: null, onSelect: vi.fn(), danger: true },
        ]}
      />
      <button>Outside</button>
    </>,
  );
  return screen.getByRole('button', { name: 'Environment actions' });
}
it('exposes its expanded state and closes with Escape, returning focus', () => {
  const trigger = show();
  expect(trigger).toHaveProperty('ariaExpanded', 'false');
  fireEvent.click(trigger);
  expect(trigger).toHaveProperty('ariaExpanded', 'true');
  const item = screen.getByRole('button', { name: 'Rename environment' });
  expect(trigger.getAttribute('aria-controls')).toBe(
    screen.getByRole('group', { name: 'Environment actions' }).id,
  );
  item.focus();
  fireEvent.keyDown(item, { key: 'Escape' });
  expect(screen.queryByRole('button', { name: 'Rename environment' })).toBeNull();
  expect(document.activeElement).toBe(trigger);
});
it('closes on outside pointer input and when focus leaves the menu', () => {
  const trigger = show();
  fireEvent.click(trigger);
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }));
  expect(screen.queryByRole('group')).toBeNull();
  fireEvent.click(trigger);
  fireEvent.blur(trigger, { relatedTarget: screen.getByRole('button', { name: 'Outside' }) });
  expect(screen.queryByRole('group')).toBeNull();
});
it('runs the selected action, closes, and keeps focus on the trigger', () => {
  const onRename = vi.fn();
  const trigger = show(onRename);
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Rename environment' }));
  expect(onRename).toHaveBeenCalledOnce();
  expect(screen.queryByRole('group')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});
