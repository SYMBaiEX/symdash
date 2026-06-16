/**
 * Symmetric secret encryption for the credential vault (AES-256-GCM).
 *
 * The 256-bit master key is the base64 `CREDENTIAL_KEY` env var — set ON the
 * Convex deployment, never in the repo. Each secret gets a fresh random 12-byte
 * IV; the stored blob is base64(iv || ciphertext+tag). Runs in Convex ACTIONS
 * (the Web Crypto `crypto.subtle` API). This is the only place a stored API key
 * exists in plaintext, and only transiently in the action runtime.
 */

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  // Allocate over a concrete ArrayBuffer so the result is a BufferSource that
  // `crypto.subtle` accepts (TS 5.7 widens `new Uint8Array(n)` to ArrayBufferLike).
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Copy bytes into a concrete ArrayBuffer-backed view (for `crypto.subtle`). */
function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(bytes.length));
  out.set(bytes);
  return out;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function getKey(): Promise<CryptoKey> {
  const raw = process.env.CREDENTIAL_KEY;
  if (!raw) throw new Error("CREDENTIAL_KEY is not configured.");
  const keyBytes = b64ToBytes(raw);
  if (keyBytes.length !== 32) {
    throw new Error("CREDENTIAL_KEY must be 32 bytes (base64-encoded).");
  }
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/** Encrypt a secret → base64(iv[12] || ciphertext+tag). */
export async function encryptSecret(plain: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      toBufferSource(new TextEncoder().encode(plain)),
    ),
  );
  const blob = new Uint8Array(iv.length + ct.length);
  blob.set(iv, 0);
  blob.set(ct, iv.length);
  return bytesToB64(blob);
}

/**
 * Constant-time string comparison for secrets (webhook tokens, shared secrets).
 * Walks the full length and XOR-accumulates so the position of the first
 * mismatch can't be inferred from response timing. Returns false for different
 * lengths but still avoids an early-return on the equal-length common path.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Decrypt a base64(iv || ciphertext+tag) blob back to the secret. */
export async function decryptSecret(blobB64: string): Promise<string> {
  const key = await getKey();
  const blob = b64ToBytes(blobB64);
  const iv = blob.slice(0, 12);
  const ct = blob.slice(12);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}
