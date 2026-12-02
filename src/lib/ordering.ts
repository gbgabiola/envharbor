import { getPreference, setPreference } from './preference';
import type { Cipher, Variable } from './models';
export type VariableSort = 'name-asc' | 'name-desc' | 'custom';
const preferences = new Map<string, VariableSort>();
export function readVariableSort(environmentId: string): VariableSort {
  if (preferences.has(environmentId)) return preferences.get(environmentId)!;
  const value = getPreference('envharbor-sort:' + environmentId);
  if (value === 'custom' || value === 'name-asc' || value === 'name-desc') return value;
  return 'name-asc';
}
export function writeVariableSort(environmentId: string, sort: VariableSort) {
  preferences.set(environmentId, sort);
  setPreference('envharbor-sort:' + environmentId, sort);
}
export function sortVariables(rows: Variable[], sort: VariableSort): Variable[] {
  if (sort === 'custom') return [...rows];
  return [...rows].sort((a, b) => {
    const order = a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    return sort === 'name-desc' ? -order : order;
  });
}
export function sameOrder(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
export function moveItem(ids: readonly string[], id: string, destination: number): string[] {
  const source = ids.indexOf(id);
  if (source < 0 || destination < 0 || destination >= ids.length || source === destination)
    return [...ids];
  const next = [...ids];
  next.splice(destination, 0, next.splice(source, 1)[0]);
  return next;
}

export interface OrganizationChange {
  service_id: string;
  expected: { id: string; revision: number }[];
  ids: string[];
  variable?: { id: string; revision: number; payload: Cipher };
}
