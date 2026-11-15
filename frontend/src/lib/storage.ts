/** Browser storage that never throws: a private window or blocked storage
 * just means nothing is remembered (reads give null, writes do nothing). */

export function getText(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** null removes the key. */
export function setText(key: string, value: string | null) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* storage blocked */
  }
}

export function getJSON<T>(key: string): T | null {
  const raw = getText(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

/** null (or undefined) removes the key. */
export function setJSON(key: string, value: unknown) {
  setText(key, value == null ? null : JSON.stringify(value))
}
