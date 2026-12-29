// A browser accepts a cookie with the prefix `__Host-` only from a secure page of this exact website.
export const SESSION_NAMES = { secure: '__Host-islaya', open: 'islaya' } as const;
export const BROWSER_NAMES = { secure: '__Host-islaya-browser', open: 'islaya-browser' } as const;
