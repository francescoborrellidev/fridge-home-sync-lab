const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The API has no authentication, so an accidental deploy must fail closed. */
export const isLocalRequest = (url: string): boolean => LOOPBACK.has(new URL(url).hostname);
