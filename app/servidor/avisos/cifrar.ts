import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";

export interface Chaves { auth: string; p256dh: string }

export function cifrar(texto: string, chaves: Chaves, sal = randomBytes(16), privada?: Buffer) {
  const emissor = createECDH("prime256v1");
  if (privada) emissor.setPrivateKey(privada);
  else emissor.generateKeys();
  const publica = emissor.getPublicKey();
  const destino = Buffer.from(chaves.p256dh, "base64url");
  const segredo = emissor.computeSecret(destino);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), destino, publica]);
  const material = hkdfSync("sha256", segredo, Buffer.from(chaves.auth, "base64url"), info, 32);
  const derivar = (nome: string, tamanho: number) =>
    Buffer.from(hkdfSync("sha256", material, sal, "Content-Encoding: " + nome + "\0", tamanho));
  const cifra = createCipheriv("aes-128-gcm", derivar("aes128gcm", 16), derivar("nonce", 12));
  // RFC 8291: um registro de 4096, com delimitador final 2.
  if (Buffer.byteLength(texto) > 3993) throw new Error("Aviso muito longo.");
  return Buffer.concat([sal, Buffer.from([0, 0, 16, 0, publica.length]), publica,
    cifra.update(texto), cifra.update(Buffer.from([2])), cifra.final(), cifra.getAuthTag()]);
}
