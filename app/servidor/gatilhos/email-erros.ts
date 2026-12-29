import { dominioValido, microsoft } from "../../compartilhado/email.ts";

export interface OpcoesRedeEmail {
  /** Destinos "host:porta" liberados em testes locais (com TLS local autoassinado). */
  liberados?: string[];
  resolverDns?: (host: string) => Promise<string[]>;
}

/** O servidor pediu para esperar. Vem antes do teste de senha: todo "não" ao entrar chega marcado como senha errada. */
const RECUSA_PASSAGEIRA = /unavailable|\binuse\b|\blimits?\b|serverbug|temporar|try again|too many|maximum number|overquota|throttl/;
const SENHA_ERRADA = /authenticationfailed|(?:invalid|incorrect|wrong|bad) (?:user|login|pass|cred)|application-specific|app password|webalert/;

const DOMINIOS_MICROSOFT = /^(?:(?:imap|outlook|imap-mail)\.)?(?:outlook|hotmail|live|msn|office365)\.[a-z.]+$/i;

export function ehServidorMicrosoft(servidor: string): boolean {
  return DOMINIOS_MICROSOFT.test(servidor.trim().toLowerCase());
}

function sanitizarMensagemErro(texto: string, senha?: string): string {
  if (!senha || senha.length < 3) return texto;
  return texto.split(senha).join("***");
}

/** Traduz erros do `imapflow`, TLS, DNS e rede para frases diretas em português do Brasil. */
export function traduzirErroImap(erro: unknown, senha?: string): { tipo: "senha" | "erro"; erro: string } {
  const err = erro as {
    message?: string;
    code?: string;
    responseText?: string;
    authenticationFailed?: boolean;
    serverResponseCode?: string;
  } | null;

  const textoBruto = [err?.code, err?.serverResponseCode, err?.responseText, err?.message]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .join(" ");
  const texto = sanitizarMensagemErro(textoBruto, senha);
  const lower = texto.toLowerCase();

  if (lower.includes("imap access is disabled") || lower.includes("not enabled for imap") || lower.includes("enable imap")) {
    return {
      tipo: "erro",
      erro: "O acesso IMAP está desligado nesta conta. Ative o IMAP nas configurações do seu provedor de e-mail e tente de novo.",
    };
  }

  const senhaErrada = SENHA_ERRADA.test(lower);
  if (!senhaErrada && RECUSA_PASSAGEIRA.test(lower)) {
    return {
      tipo: "erro",
      erro: "O servidor de e-mail está recusando conexões por enquanto. Espere um pouco e tente de novo.",
    };
  }

  if (senhaErrada || err?.authenticationFailed || lower.includes("authentication failed") || lower.includes("login failed")) {
    return {
      tipo: "senha",
      erro: "O servidor recusou a senha. Use uma senha de aplicativo no lugar da sua senha comum e confira se a verificação em duas etapas está ligada.",
    };
  }

  if (lower.includes("nonexistent") || lower.includes("trycreate") || lower.includes("mailbox does not exist") || lower.includes("doesn't exist")) {
    return {
      tipo: "erro",
      erro: "Essa pasta não existe nessa conta de e-mail. Escolha outra pasta.",
    };
  }

  if (
    lower.includes("cert_") ||
    lower.includes("self_signed") ||
    lower.includes("self-signed") ||
    lower.includes("unable_to_verify") ||
    lower.includes("err_tls_cert") ||
    lower.includes("hostname_mismatch") ||
    lower.includes("depth_zero") ||
    lower.includes("certificate")
  ) {
    return {
      tipo: "erro",
      erro: "O certificado de segurança deste servidor não é válido. Confira o endereço e a porta TLS.",
    };
  }

  if (lower.includes("enotfound") || lower.includes("eai_again") || lower.includes("eai_noname")) {
    return {
      tipo: "erro",
      erro: "Não encontrei esse servidor de e-mail. Confira o endereço do servidor IMAP.",
    };
  }

  if (lower.includes("wrong_version_number") || lower.includes("ssl routines") || lower.includes("econnrefused")) {
    return {
      tipo: "erro",
      erro: "O servidor recusou a conexão segura. Confira se o endereço está certo e se a porta usa TLS (normalmente 993).",
    };
  }

  if (
    lower.includes("etimedout") ||
    lower.includes("enetunreach") ||
    lower.includes("ehostunreach") ||
    lower.includes("econnreset") ||
    lower.includes("timeout") ||
    lower.includes("socket")
  ) {
    return {
      tipo: "erro",
      erro: "Não consegui alcançar o servidor de e-mail. Confira a conexão com a internet e tente de novo.",
    };
  }

  return {
    tipo: "erro",
    erro: "Não consegui conectar nessa conta de e-mail. Confira o servidor, a porta TLS e a senha de aplicativo.",
  };
}

/**
 * Valida servidor, porta TLS e protege contra endereços internos usando `Rede`.
 * `definitivo`: tentar de novo não muda nada até alguém trocar o endereço. Sem ele, foi a rede ou o DNS.
 */
export async function validarDestinoImap(
  servidor: string,
  porta: number,
  opcoesRede?: OpcoesRedeEmail,
): Promise<{ ok: true; ip: string; localLiberado: boolean } | { ok: false; erro: string; definitivo: boolean }> {
  const host = servidor.trim().toLowerCase();
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
    return { ok: false, erro: "Informe uma porta TLS válida, como 993.", definitivo: true };
  }
  if (porta === 143) {
    return { ok: false, erro: "A porta 143 não usa TLS direto. Use a porta segura com TLS (normalmente 993).", definitivo: true };
  }
  if (ehServidorMicrosoft(host)) {
    return { ok: false, erro: microsoft, definitivo: true };
  }

  const chave = `${host}:${porta}`;
  const liberados = new Set((opcoesRede?.liberados ?? []).map((x) => x.trim().toLowerCase()));
  const localLiberado = liberados.has(chave);

  if (!localLiberado && !dominioValido(host)) {
    return { ok: false, erro: "Informe o endereço do servidor IMAP, como imap.gmail.com.", definitivo: true };
  }

  try {
    const { Rede } = await import("../aplicativos/rede.ts");
    const url = new URL(`https://${host}:${porta}`);
    const rede = new Rede(url.href, {
      permiteLocal: localLiberado,
      resolverDns: opcoesRede?.resolverDns,
    });
    const ip = await rede.conferir(url);
    return { ok: true, ip, localLiberado };
  } catch (erro) {
    const { Aviso } = await import("../aplicativos/rede.ts");
    if (erro instanceof Aviso) {
      return { ok: false, erro: "Endereço bloqueado. Use o servidor IMAP público do seu provedor.", definitivo: true };
    }
    const traduzido = traduzirErroImap(erro);
    return { ok: false, erro: traduzido.erro, definitivo: false };
  }
}
