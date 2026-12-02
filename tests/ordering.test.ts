import { expect, it } from 'vitest';
import { moveItem, sameOrder, sortVariables } from '../src/lib/ordering';
const rows = ['Z_LAST', 'A_FIRST', 'MIDDLE'].map((key, index) => ({
  id: String(index),
  key,
  value: 'synthetic',
  note: '',
}));
it('sorts by name without mutating the encrypted collection order', () => {
  expect(sortVariables(rows, 'name-asc').map((row) => row.key)).toEqual([
    'A_FIRST',
    'MIDDLE',
    'Z_LAST',
  ]);
  expect(sortVariables(rows, 'name-desc').map((row) => row.key)).toEqual([
    'Z_LAST',
    'MIDDLE',
    'A_FIRST',
  ]);
  expect(sortVariables(rows, 'custom')).toEqual(rows);
  expect(rows.map((row) => row.key)).toEqual(['Z_LAST', 'A_FIRST', 'MIDDLE']);
});
it('moves stable IDs without adding or dropping rows and recognizes reverted changes', () => {
  const ids = ['a', 'b', 'c'];
  const moved = moveItem(ids, 'a', 2);
  expect(moved).toEqual(['b', 'c', 'a']);
  expect(ids).toEqual(['a', 'b', 'c']);
  expect(sameOrder(moveItem(moved, 'a', 0), ids)).toBe(true);
  expect(moveItem(ids, 'missing', 0)).toEqual(ids);
  expect(moveItem(ids, 'a', -1)).toEqual(ids);
});
