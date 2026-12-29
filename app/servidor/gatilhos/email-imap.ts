import net from "node:net";
import { type FetchMessageObject, ImapFlow } from "imapflow";
import type { GatilhoEmail, ResumoEmail } from "../../compartilhado/email.ts";
import type { CredenciaisEmailInternas } from "../dados/contas-email.ts";
import {
  emailDoEnvelope,
  type EmailInterpretado,
  emailPassaNoFiltro,
  envelopePodePassar,
  interpretarEmailBruto,
} from "./email-conteudo.ts";
import { ehServidorMicrosoft, type OpcoesRedeEmail, traduzirErroImap, validarDestinoImap } from "./email-erros.ts";

export { ehServidorMicrosoft, type OpcoesRedeEmail, traduzirErroImap, validarDestinoImap };

export const PORTA_IMAP_TLS_PADRAO = 993;
/** Acima disto só o começo do e-mail é baixado, sem os anexos. */
export const LIMITE_EMAIL_BYTES = 30 * 1024 * 1024;
const COMECO_DO_EMAIL_BYTES = 512 * 1024;
const LIMITE_PREVIA_BYTES = 1024 * 1024;
const MAX_PREVIA_EXAMINAR = 30;
const MAX_PREVIA_RESULTADOS = 5;

export type ResultadoTesteImap =
  | { ok: true }
  | { ok: false; tipo: "senha" | "erro"; erro: string };

export function criarClienteImap(
  cred: Pick<CredenciaisEmailInternas, "servidor" | "porta" | "usuario" | "senha">,
  destino: { ip: string; localLiberado: boolean },
  silencioMaximoMs = 60_000,
): ImapFlow {
  return new ImapFlow({
    host: destino.ip,
    port: cred.porta,
    secure: true,
    auth: { user: cred.usuario, pass: cred.senha },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: silencioMaximoMs,
    tls: {
      ...(net.isIP(cred.servidor) ? {} : { servername: cred.servidor }),
      rejectUnauthorized: !destino.localLiberado,
    },
  });
}

export async function encerrarClienteSilencioso(client: ImapFlow): Promise<void> {
  try {
    await Promise.race([
      client.logout(),
      new Promise<void>((r) => setTimeout(r, 1500)),
    ]);
  } catch {
    // Ignora erro ao fechar conexão já caída.
  } finally {
    try {
      client.close();
    } catch {
      // Ignora.
    }
  }
}

/** Testa de verdade: resolve e valida o servidor, entra na conta e abre a caixa de entrada. */
export async function testarContaImap(
  cred: Pick<CredenciaisEmailInternas, "servidor" | "porta" | "usuario" | "senha">,
  opcoesRede?: OpcoesRedeEmail,
): Promise<ResultadoTesteImap> {
  const destino = await validarDestinoImap(cred.servidor, cred.porta, opcoesRede);
  if (!destino.ok) return { ok: false, tipo: "erro", erro: destino.erro };

  const client = criarClienteImap(cred, destino);
  client.on("error", () => {});
  try {
    await client.connect();
    await client.mailboxOpen("INBOX", { readOnly: true });
    return { ok: true };
  } catch (erro) {
    const traduzido = traduzirErroImap(erro, cred.senha);
    return { ok: false, ...traduzido };
  } finally {
    await encerrarClienteSilencioso(client);
  }
}

/** Lista as pastas disponíveis na conta IMAP, com INBOX sempre em primeiro. */
export async function listarPastasImap(
  cred: Pick<CredenciaisEmailInternas, "servidor" | "porta" | "usuario" | "senha">,
  opcoesRede?: OpcoesRedeEmail,
): Promise<{ ok: true; pastas: string[] } | { ok: false; tipo: "senha" | "erro"; erro: string }> {
  const destino = await validarDestinoImap(cred.servidor, cred.porta, opcoesRede);
  if (!destino.ok) return { ok: false, tipo: "erro", erro: destino.erro };

  const client = criarClienteImap(cred, destino);
  client.on("error", () => {});
  try {
    await client.connect();
    const lista = await client.list();
    const vistas = new Set<string>();
    const outras: string[] = [];
    for (const item of lista) {
      const caminho = item.path?.trim();
      if (!caminho || vistas.has(caminho)) continue;
      vistas.add(caminho);
      if (caminho.toUpperCase() !== "INBOX") outras.push(caminho);
    }
    outras.sort((a, b) => a.localeCompare(b, "pt-BR"));
    const pastas = ["INBOX", ...outras];
    return { ok: true, pastas };
  } catch (erro) {
    const traduzido = traduzirErroImap(erro, cred.senha);
    return { ok: false, ...traduzido };
  } finally {
    await encerrarClienteSilencioso(client);
  }
}

/** Baixa e interpreta um e-mail. Null quando ele já não está mais na caixa. */
export async function abrirEmail(client: ImapFlow, msg: FetchMessageObject): Promise<EmailInterpretado | null> {
  const grandeDemais = (msg.size ?? 0) > LIMITE_EMAIL_BYTES;
  const baixado = await client.fetchOne(
    String(msg.uid),
    { source: grandeDemais ? { start: 0, maxLength: COMECO_DO_EMAIL_BYTES } : true },
    { uid: true },
  );
  if (!baixado || !baixado.source) return null;
  try {
    return await interpretarEmailBruto(baixado.source, { grandeDemais });
  } catch {
    return emailSemConteudo(msg);
  }
}

/** Um e-mail que não abre ainda dispara a rotina com o que se sabe dele: some da fila, mas não some da pessoa. */
export function emailSemConteudo(msg: FetchMessageObject): EmailInterpretado {
  return emailDoEnvelope(msg.envelope, "(não consegui abrir o conteúdo deste e-mail)");
}

/** Busca até 5 e-mails recentes que passariam no filtro (somente remetente, assunto e data). */
export async function buscarPreviaImap(
  cred: Pick<CredenciaisEmailInternas, "servidor" | "porta" | "usuario" | "senha">,
  gatilho: Pick<GatilhoEmail, "pasta" | "de" | "assunto" | "corpo" | "comAnexo">,
  opcoesRede?: OpcoesRedeEmail,
): Promise<{ ok: true; emails: ResumoEmail[]; totalAnalisado: number } | { ok: false; tipo: "senha" | "erro"; erro: string }> {
  const destino = await validarDestinoImap(cred.servidor, cred.porta, opcoesRede);
  if (!destino.ok) return { ok: false, tipo: "erro", erro: destino.erro };

  const client = criarClienteImap(cred, destino);
  client.on("error", () => {});
  try {
    await client.connect();
    const pasta = gatilho.pasta?.trim() || "INBOX";
    const caixa = await client.mailboxOpen(pasta, { readOnly: true });
    const total = Number(caixa.exists ?? 0);
    if (total === 0) return { ok: true, emails: [], totalAnalisado: 0 };

    const inicio = Math.max(1, total - MAX_PREVIA_EXAMINAR + 1);
    const mensagens = await client.fetchAll(`${inicio}:${total}`, { uid: true, size: true, envelope: true });
    // Mais recentes primeiro.
    mensagens.sort((a, b) => (b.uid ?? 0) - (a.uid ?? 0));

    const encontrados: ResumoEmail[] = [];
    for (const m of mensagens) {
      if (!envelopePodePassar(m.envelope, gatilho)) continue;
      let email = emailDoEnvelope(m.envelope);
      // O envelope já diz de quem é e o assunto: só abre quando o filtro depende do que está dentro.
      if (gatilho.corpo || gatilho.comAnexo || m.envelope?.from?.length !== 1 || !email.remetenteEndereco) {
        const comeco = await client.fetchOne(
          String(m.uid),
          { source: { start: 0, maxLength: LIMITE_PREVIA_BYTES } },
          { uid: true },
        );
        if (!comeco || !comeco.source) continue;
        email = await interpretarEmailBruto(comeco.source).catch(() => email);
      }
      if (!emailPassaNoFiltro(email, gatilho)) continue;
      encontrados.push({ de: email.remetenteExibicao, assunto: email.assunto || "(sem assunto)", data: email.dataIso });
      if (encontrados.length >= MAX_PREVIA_RESULTADOS) break;
    }
    return { ok: true, emails: encontrados, totalAnalisado: mensagens.length };
  } catch (erro) {
    const traduzido = traduzirErroImap(erro, cred.senha);
    return { ok: false, ...traduzido };
  } finally {
    await encerrarClienteSilencioso(client);
  }
}
