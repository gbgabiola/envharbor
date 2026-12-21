// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Pagination } from '../src/components/ui/pagination';
afterEach(cleanup);
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
it('renders nothing for a single page', () => {
  render(<Pagination label="Test pages" pageIndex={0} pageCount={1} onPageChange={() => {}} />);
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});
it('moves between pages and disables the ends', () => {
  const onPageChange = vi.fn();
  const { rerender } = render(
    <Pagination label="Test pages" pageIndex={0} pageCount={3} onPageChange={onPageChange} />,
  );
  expect(screen.getByRole('navigation', { name: 'Test pages' }).textContent).toContain(
    'Page 1 of 3',
  );
  expect(button('Previous').disabled).toBe(true);
  fireEvent.click(button('Next'));
  expect(onPageChange).toHaveBeenLastCalledWith(1);
  rerender(
    <Pagination label="Test pages" pageIndex={2} pageCount={3} onPageChange={onPageChange} />,
  );
  expect(button('Next').disabled).toBe(true);
  fireEvent.click(button('Previous'));
  expect(onPageChange).toHaveBeenLastCalledWith(1);
});
it('disables both buttons while busy', () => {
  render(
    <Pagination label="Test pages" pageIndex={1} pageCount={3} disabled onPageChange={() => {}} />,
  );
  expect([button('Previous').disabled, button('Next').disabled]).toEqual([true, true]);
});
