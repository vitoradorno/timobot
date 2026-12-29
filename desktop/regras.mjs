// Adaptado de OpenMausBot (Apache-2.0): electron/server-probe.mjs, diagnóstico e resposta limitada.
import { isIPv4 } from "node:net";

export function endereco(valor) {
  const texto = typeof valor === "string" ? valor.trim() : "";
  const url = URL.parse(texto);
  if (!url || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(texto) || url.username || url.password || !Number(url.port || 1))
    throw Error("Cole só o endereço, como https://bots.empresa.com.br.");
  const h = url.hostname;
  const privado = h === "localhost" || h === "[::1]" || /^\[f[cd][\da-f]{2}:/i.test(h) ||
    (isIPv4(h) && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h));
  if (url.protocol === "http:" && !privado) throw Error("Fora da rede particular, use um endereço com https://.");
  return url.origin;
}

export function navegar(alvo, origem) {
  const url = URL.parse(alvo);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return "negar";
  return url.origin === origem ? "aqui" : "fora";
}

export function conversa(link) {
  return /^timobot:\/\/e\/[\w-]+\/c\/[\w-]+$/.test(link) ? link.slice(9) : null;
}

export function limites(salvo, areas) {
  const area = areas.find(a => salvo && Number.isInteger(salvo.x) && Number.isInteger(salvo.y) &&
    salvo.x >= a.x && salvo.x < a.x + a.width - 120 && salvo.y >= a.y && salvo.y < a.y + a.height - 48);
  const {width, height} = area || areas[0];
  const w = Math.min(width, Number.isInteger(salvo?.width) ? Math.max(360, salvo.width) : 1220);
  const h = Math.min(height, Number.isInteger(salvo?.height) ? Math.max(420, salvo.height) : 820);
  return {width:w, height:h, ...area && {x:Math.min(salvo.x, area.x+width-w), y:Math.min(salvo.y, area.y+height-h)}};
}

export function diagnostico(erro) {
  const texto = `${erro?.message} ${erro?.cause?.code} ${erro?.cause?.message} ${erro?.name}`;
  if (/redirect/i.test(texto)) return "Esse site não respondeu como Timobot. Confira o endereço.";
  if (/NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN|EAI_NONAME/i.test(texto)) return "Não encontrei esse endereço. Confira o nome e a conexão.";
  if (/ERR_CERT|CERT_|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME|certificate/i.test(texto)) return "O certificado não é válido. Peça a quem cuida do servidor para conferir.";
  if (/TimeoutError|TIMED_OUT|ETIMEDOUT|aborted/i.test(texto)) return "O servidor demorou para responder. Tente de novo.";
  if (/CONNECTION_REFUSED|ECONNREFUSED/i.test(texto)) return "O servidor não aceitou a conexão. Confira se está ligado.";
  return "Sem conexão com o servidor. Confira a rede e tente de novo.";
}

async function ler(resposta) {
  const leitor = resposta.body?.getReader();
  if (!leitor) return null;
  const partes = [];
  let tamanho = 0;
  for (;;) {
    const {done, value} = await leitor.read();
    if (done) break;
    tamanho += value.byteLength;
    if (tamanho > 4096) {
      void leitor.cancel().catch(() => {});
      return null;
    }
    partes.push(value);
  }
  try { return JSON.parse(Buffer.concat(partes).toString("utf8")); } catch { return null; }
}

export async function conferir(origem, buscar = fetch, prazo = 6500) {
  let dado;
  try {
    const resposta = await buscar(endereco(origem)+"/api/saude", {
      redirect:"manual", cache:"no-store", credentials:"omit", signal:AbortSignal.timeout(prazo)
    });
    if (resposta.status === 200) dado = await ler(resposta);
    else void resposta.body?.cancel().catch(() => {});
  } catch (erro) { throw Error(diagnostico(erro)); }
  if (dado?.ok !== true || typeof dado.versao !== "string" || !/^\d+\.\d+\.\d+[\w.+-]{0,32}$/.test(dado.versao))
    throw Error("Esse site não respondeu como Timobot. Confira o endereço.");
  return dado.versao;
}

export async function escolherPorta(porta, livre, identificar) {
  if (await livre(porta)) return {porta, existente:false};
  if (await identificar(porta)) return {porta, existente:true};
  // Zero pede ao sistema uma porta livre no próprio listen, sem reservá-la antes.
  return {porta:0, existente:false};
}
