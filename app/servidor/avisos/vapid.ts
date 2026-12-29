import { generateKeyPairSync, sign } from "node:crypto";

export function criarPar() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x, y } = publicKey.export({ format: "jwk" });
  return {
    publica: Buffer.concat([Buffer.from([4]), Buffer.from(x!, "base64url"), Buffer.from(y!, "base64url")]).toString("base64url"),
    privada: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
  };
}

export type Par = ReturnType<typeof criarPar>;
const codificar = (valor: object) => Buffer.from(JSON.stringify(valor)).toString("base64url");

export function autorizar(par: Par, endereco: URL, contato?: string) {
  const dados = { aud: endereco.origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: contato };
  const corpo = codificar({ typ: "JWT", alg: "ES256" }) + "." + codificar(dados);
  const assinatura = sign("sha256", Buffer.from(corpo), { key: par.privada, dsaEncoding: "ieee-p1363" });
  return `vapid t=${corpo}.${assinatura.toString("base64url")}, k=${par.publica}`;
}
