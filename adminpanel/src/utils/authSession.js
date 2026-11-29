// Decoding only avoids a known-expired request; the server still validates the session.
export const isAccessTokenExpired = (token, now = Date.now()) => {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload));
    return !Number.isFinite(exp) || exp * 1000 <= now + 30000;
  } catch {
    return true;
  }
};

export const authFetch = (url, options = {}) =>
  fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
