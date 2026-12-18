/**
 * When a Bakong token stops working, read from its JWT "exp" claim. Returns
 * null when the token is not a JWT or has no expiry: it is not verified here,
 * only read, so that the server can warn before payments stop being confirmed.
 */
export function readTokenExpiry(token: string): Date | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { exp?: unknown };
    return typeof exp === 'number' && Number.isFinite(exp) ? new Date(exp * 1000) : null;
  } catch {
    return null;
  }
}
