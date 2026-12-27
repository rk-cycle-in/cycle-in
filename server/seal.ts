// Story A6: proves a chat is one this server wrote, so the server needn't keep it (ADR-0084).
const bytes = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

const keyFrom = (secret: string): Promise<CryptoKey> => crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** `what` keeps one use of the secret from standing in for another. */
export const sealOf = async (secret: string, what: "chat" | "address", text: string): Promise<string> => hex(await crypto.subtle.sign("HMAC", await keyFrom(secret), bytes(`${what}:${text}`)));

/** `verify` takes as long whether it's nearly right or not. */
export async function isSealed(secret: string, what: "chat" | "address", text: string, seal: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(seal)) return false;
  const mark = Uint8Array.from(seal.match(/../g) ?? [], (h) => parseInt(h, 16));
  return crypto.subtle.verify("HMAC", await keyFrom(secret), mark, bytes(`${what}:${text}`));
}
