import { constants, createPublicKey, publicEncrypt } from 'node:crypto';

/** PayWay encrypts in pieces of this size: the most a 1024-bit key can hold. */
const CHUNK_BYTES = 117;

/** Base64 of the JSON, encrypted piece by piece with PayWay's public key (merchant_auth). */
export function encryptForPayway(data: object, publicKeyPem: string): string {
  const plain = Buffer.from(JSON.stringify(data));
  const chunks = Array.from({ length: Math.ceil(plain.length / CHUNK_BYTES) }, (_, i) =>
    publicEncrypt(
      { key: publicKeyPem, padding: constants.RSA_PKCS1_PADDING },
      plain.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES),
    ),
  );
  return Buffer.concat(chunks).toString('base64');
}

/** Refuses private keys: refunds never need one, so it should not be on this server. */
export function isPublicKeyPem(value: unknown): boolean {
  if (typeof value !== 'string' || !/^-----BEGIN (RSA )?PUBLIC KEY-----/.test(value.trim())) {
    return false;
  }
  try {
    return createPublicKey(value).asymmetricKeyType === 'rsa';
  } catch {
    return false;
  }
}
