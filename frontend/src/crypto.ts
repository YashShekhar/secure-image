// ECDH (P-256) + AES-GCM helpers using Web Crypto

export async function generateECDH(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey", "deriveBits"]
  );
}

export async function exportPublicKeyRaw(pubKey: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", pubKey); // 65 bytes (uncompressed)
  return bufToB64(raw);
}

export async function importPeerPublicKeyRaw(b64: string): Promise<CryptoKey> {
  const raw = b64ToBuf(b64);
  return crypto.subtle.importKey(
    "raw",
    raw,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    []
  );
}

export async function deriveAesKey(
  myPriv: CryptoKey,
  peerPub: CryptoKey
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: peerPub },
    myPriv,
    { name: "AES-GCM", length: 256 },
    false, // not extractable
    ["encrypt", "decrypt"]
  );
}

export async function encryptBytes(aesKey: CryptoKey, bytes: ArrayBuffer) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    bytes
  );
  // Use iv.slice().buffer to ensure we get the correct buffer slice
  return { iv: bufToB64(iv.slice().buffer), ct: bufToB64(ct) };
}

export async function decryptBytes(
  aesKey: CryptoKey,
  ivB64: string,
  ctB64: string
) {
  const iv = new Uint8Array(b64ToBuf(ivB64));
  const ct = b64ToBuf(ctB64);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, ct);
}

// small utils
export function bufToB64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function b64ToBuf(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
