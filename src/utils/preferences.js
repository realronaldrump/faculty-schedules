// Preserve browser preferences once, under the first existing user who returns.
export function readPreference(key, uid) {
  try {
    if (!uid) return localStorage.getItem(key);
    const scoped = localStorage.getItem(key + ":" + uid);
    if (scoped !== null) return scoped;
    const legacy = localStorage.getItem(key);
    if (legacy !== null && localStorage.getItem("hsd:legacyUser") === uid) return legacy;
  } catch {
    /* Private browsing can disable storage. */
  }
  return null;
}

export function savePreference(key, value, uid) {
  try {
    localStorage.setItem(uid ? key + ":" + uid : key, value);
  } catch {
    /* Preserve in-memory preferences when storage is unavailable. */
  }
}

export function claimPreferences(uid) {
  try {
    if (!localStorage.getItem("hsd:legacyUser")) localStorage.setItem("hsd:legacyUser", uid);
  } catch {
    /* Storage is optional. */
  }
}
