import { describe, expect, it } from 'vitest';
import { compareVariables } from '../src/lib/comparison';
import type { Variable } from '../src/lib/models';
const variable = (key: string, value = '', note = ''): Variable => ({
  id: crypto.randomUUID(),
  key,
  value,
  note,
});
describe('environment comparison', () => {
  it('matches case-sensitive names rather than environment-specific IDs and preserves empty values', () => {
    expect(
      compareVariables(
        [variable('TOKEN'), variable('token', 'lower')],
        [variable('TOKEN'), variable('OTHER')],
      ),
    ).toEqual([
      { key: 'OTHER', status: 'right-only' },
      { key: 'TOKEN', status: 'same' },
      { key: 'token', status: 'left-only' },
    ]);
  });
  it('distinguishes value, note, and combined changes without returning credentials', () => {
    const rows = compareVariables(
      [
        variable('A', 'first-secret'),
        variable('B', 'same', 'first-note'),
        variable('C', 'first-secret', 'first-note'),
      ],
      [
        variable('A', 'second-secret'),
        variable('B', 'same', 'second-note'),
        variable('C', 'second-secret', 'second-note'),
      ],
    );
    expect(rows).toEqual([
      { key: 'A', status: 'value' },
      { key: 'B', status: 'note' },
      { key: 'C', status: 'value-and-note' },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/first-secret|second-secret|first-note|second-note/);
  });
  it('compares two empty environments', () => {
    expect(compareVariables([], [])).toEqual([]);
  });
});
