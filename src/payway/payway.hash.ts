import { createHmac } from 'node:crypto';

/** Base64 HMAC-SHA512 of the concatenated values. Missing fields count as ''. */
export function signPayway(values: readonly (string | undefined)[], apiKey: string): string {
  return createHmac('sha512', apiKey)
    .update(values.map((value) => value ?? '').join(''))
    .digest('base64');
}

/** PayWay req_time: YYYYMMDDHHmmss in UTC. */
export function formatRequestTime(date: Date): string {
  return date.toISOString().replace(/\D/g, '').slice(0, 14);
}
