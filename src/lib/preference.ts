export function getPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function setPreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* A blocked preference store must not prevent a backup download. */
  }
}
