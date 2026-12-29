// Adaptado de Rakazo (Apache-2.0): packages/adapters/src/routines/routine-triggers.ts
export interface GatilhoEmail {
  tipo: "email";
  contaId: string;
  pasta: string;
  de?: string[];
  assunto?: string;
  corpo?: string;
  comAnexo?: boolean;
}

export interface ContaDeEmail {
  id: string;
  endereco: string;
  servidor: string;
  porta: number;
  usuario: string;
  estado: "conectada" | "senha" | "erro";
  aviso: string | null;
  rotinas: string[];
}

export interface ResumoEmail {
  de: string;
  assunto: string;
  data: string;
}

export const microsoft = "Outlook e Microsoft 365 não aceitam senha por IMAP. Escolha Chamada e use o Power Automate ou o Zapier.";

export const provedores = [
  { nome: "Gmail e Google Workspace", dominios: ["gmail.com", "googlemail.com"], servidor: "imap.gmail.com",
    ajuda: "Ative a verificação em duas etapas e crie uma senha de app na Conta Google.", link: "https://myaccount.google.com/apppasswords" },
  { nome: "iCloud", dominios: ["icloud.com", "me.com", "mac.com"], servidor: "imap.mail.me.com",
    ajuda: "Em Início de sessão e segurança, crie uma senha específica de app.", link: "https://account.apple.com/" },
  { nome: "Zoho", dominios: ["zoho.com", "zohomail.com"], servidor: "imap.zoho.com",
    ajuda: "Em Segurança, crie uma senha específica de aplicativo. Libere o IMAP no Zoho Mail.", link: "https://accounts.zoho.com/home#security" },
  { nome: "Hostinger", dominios: ["hostinger.com", "hostinger.com.br"], servidor: "imap.hostinger.com",
    ajuda: "Confira o acesso IMAP em E-mails no painel.", link: "https://hpanel.hostinger.com/emails" },
  { nome: "Titan", dominios: ["titan.email"], servidor: "imap.titan.email",
    ajuda: "Libere o acesso de aplicativos externos nas configurações do Titan.", link: "https://support.titan.email/hc/en-us/search?query=IMAP" },
  { nome: "UOL", dominios: ["uol.com.br"], servidor: "imap.uol.com.br",
    ajuda: "Confira o acesso IMAP na ajuda do UOL Mail.", link: "https://email.uol.com.br/paginas-de-ajuda/sobre/configuracoes/imap-pop/configurar-uol-mail---iphone.jhtm" },
  { nome: "Locaweb", dominios: ["locaweb.com.br"], servidor: "email-ssl.com.br",
    ajuda: "Confira as configurações de entrada da conta na Locaweb.", link: "https://www.locaweb.com.br/ajuda/wiki/configuracao-de-outlook-email-locaweb/" },
];

export function sugerirEmail(endereco: string) {
  const [nome, dominio = ""] = endereco.trim().toLowerCase().split("@");
  const provedor = provedores.find(p => p.dominios.includes(dominio));
  return {
    servidor: provedor?.servidor ?? (dominio ? "imap." + dominio : ""),
    usuario: ["imap.mail.me.com", "imap.uol.com.br"].includes(provedor?.servidor ?? "") ? nome : endereco.trim(),
    bloqueado: /^(outlook|hotmail|live|msn)\.(com(\.br)?|pt|fr|es|de|co\.uk)$/.test(dominio),
  };
}

export const dominioValido = (s: string) => s.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(s);
export function enderecoValido(s: string) {
  const [nome, dominio, extra] = s.split("@");
  return extra === undefined && /^[^\s<>,";@\p{C}]{1,64}$/u.test(nome) && !!dominio && dominioValido(dominio);
}

export function validarEmail(g: GatilhoEmail, contas: { id: string; endereco: string }[]) {
  const conta = contas.find(c => c.id === g.contaId);
  if (!conta) return { ok: false, erro: "Escolha uma conta de e-mail ligada ao espaço." } as const;
  // Filtro desconhecido não pode virar uma rotina que recebe tudo.
  const campos = ["tipo", "contaId", "pasta", "de", "assunto", "corpo", "comAnexo"];
  if (g.tipo !== "email" || Object.keys(g).some(k => !campos.includes(k)) ||
      [g.pasta, g.assunto, g.corpo].some(v => v !== undefined && (typeof v !== "string" || v.length > 500 || /[\r\n\0]/.test(v))) ||
      (g.comAnexo !== undefined && typeof g.comAnexo !== "boolean"))
    return { ok: false, erro: "Confira a pasta e os filtros. Use até 500 caracteres por campo." } as const;
  const itens = g.de === undefined ? [] : g.de;
  if (!Array.isArray(itens) || itens.length > 50 || itens.some(item => typeof item !== "string"))
    return { ok: false, erro: "Use até 50 remetentes." } as const;
  const de = [...new Set(itens.map(item => item.trim().toLowerCase()).map(s => s.includes("@") ? s : "@" + s))];
  if (de.some(s => s.startsWith("@") ? !dominioValido(s.slice(1)) : !enderecoValido(s)))
    return { ok: false, erro: "Use endereços ou domínios como @cliente.com.br, separados por vírgula." } as const;
  const normalizado: GatilhoEmail = { tipo: "email", contaId: conta.id, pasta: g.pasta?.trim() || "INBOX",
    de, assunto: g.assunto?.trim() || "", corpo: g.corpo?.trim() || "", comAnexo: !!g.comAnexo };
  return { ok: true, normalizado, endereco: conta.endereco } as const;
}

/** A rotina volta a contar do agora: conta ou pasta nova, ou religada depois de uma pausa. */
export function emailRecomeca(
  antes: { ativa: boolean; gatilho: { tipo: string } },
  depois: { ativa: boolean; gatilho: { tipo: string } },
): boolean {
  if (depois.gatilho.tipo !== "email") return false;
  const [a, d] = [antes.gatilho as GatilhoEmail, depois.gatilho as GatilhoEmail];
  return (!antes.ativa && depois.ativa) || a.tipo !== "email" || a.contaId !== d.contaId || a.pasta !== d.pasta;
}

/** O Google mostra a senha de app em blocos, "abcd efgh ijkl mnop", e os espaços não fazem parte dela. */
export const limparSenhaDeApp = (servidor: string, senha: string) =>
  /(?:^|\.)(?:gmail|googlemail)\.com$/.test(servidor) ? senha.replace(/\s+/g, "") : senha.trim();

export function fraseEmail(g: GatilhoEmail) {
  return ["Quando chegar e-mail", g.de?.length && "de " + g.de.join(", "),
    g.assunto && 'com "' + g.assunto + '" no assunto', g.corpo && 'com "' + g.corpo + '" no texto',
    g.comAnexo && "com anexo"].filter(Boolean).join(" ");
}
