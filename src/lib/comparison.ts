import type { Variable } from './models';

export type ComparisonStatus =
  'same' | 'value' | 'note' | 'value-and-note' | 'left-only' | 'right-only';
export interface ComparisonRow {
  key: string;
  status: ComparisonStatus;
}
export function compareVariables(
  left: readonly Variable[],
  right: readonly Variable[],
): ComparisonRow[] {
  const first = new Map(left.map((variable) => [variable.key, variable]));
  const second = new Map(right.map((variable) => [variable.key, variable]));
  return [...new Set([...first.keys(), ...second.keys()])].sort().map((key) => {
    const a = first.get(key),
      b = second.get(key);
    let status: ComparisonStatus;
    if (!a) status = 'right-only';
    else if (!b) status = 'left-only';
    else if (a.value !== b.value && a.note !== b.note) status = 'value-and-note';
    else if (a.value !== b.value) status = 'value';
    else if (a.note !== b.note) status = 'note';
    else status = 'same';
    return { key, status };
  });
}
