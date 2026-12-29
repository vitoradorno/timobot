/** Transforma os dados crus de uma ação numa lista curta e legível, para quem aprova saber o que vai sair. */

export interface CampoDaAcao {
  rotulo: string;
  valor: string;
}

const ROTULOS: Record<string, string> = {
  to: "Para",
  recipient: "Para",
  recipients: "Para",
  cc: "Cópia",
  bcc: "Cópia oculta",
  subject: "Assunto",
  title: "Título",
  name: "Nome",
  summary: "Título",
  body: "Mensagem",
  htmlbody: "Mensagem",
  message: "Mensagem",
  text: "Texto",
  content: "Conteúdo",
  comment: "Comentário",
  description: "Descrição",
  notes: "Observações",
  start: "Início",
  starttime: "Início",
  end: "Fim",
  endtime: "Fim",
  date: "Data",
  dueon: "Prazo",
  duedate: "Prazo",
  scheduledat: "Agendado para",
  attendees: "Convidados",
  location: "Local",
  assignee: "Responsável",
  project: "Projeto",
  channel: "Canal",
  channelid: "Canal",
  url: "Endereço",
  link: "Endereço",
  path: "Arquivo",
  filepath: "Arquivo",
  filename: "Arquivo",
  file: "Arquivo",
  query: "Busca",
  q: "Busca",
  amount: "Valor",
  price: "Valor",
  quantity: "Quantidade",
};

const semSeparador = (chave: string) => chave.toLowerCase().replace(/[^a-z0-9]/g, "");

function legivel(chave: string): string {
  const palavras = chave
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return palavras.charAt(0).toUpperCase() + palavras.slice(1);
}

function emTexto(valor: unknown): string | null {
  if (typeof valor === "string") return valor.trim() || null;
  if (typeof valor === "number") return String(valor);
  if (typeof valor === "boolean") return valor ? "Sim" : "Não";
  if (Array.isArray(valor)) {
    const partes = valor.map(emTexto);
    if (partes.length === 0 || partes.some((p) => p === null)) return null;
    return partes.join(", ");
  }
  if (valor && typeof valor === "object") {
    const o = valor as Record<string, unknown>;
    const principal = o.email ?? o.address ?? o.dateTime ?? o.date ?? o.name ?? o.title;
    return typeof principal === "string" ? principal.trim() || null : null;
  }
  return null;
}

/** `restantes` conta o que não coube aqui e só aparece nos detalhes técnicos. */
export function camposDaAcao(entrada: unknown): { campos: CampoDaAcao[]; restantes: number } {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return { campos: [], restantes: 0 };
  const conhecidos: CampoDaAcao[] = [];
  const outros: CampoDaAcao[] = [];
  let restantes = 0;
  for (const [chave, bruto] of Object.entries(entrada as Record<string, unknown>)) {
    if (bruto === null || bruto === undefined || bruto === "") continue;
    const valor = emTexto(bruto);
    if (valor === null) {
      restantes += 1;
      continue;
    }
    const rotulo = ROTULOS[semSeparador(chave)];
    if (rotulo) conhecidos.push({ rotulo, valor });
    else outros.push({ rotulo: legivel(chave), valor });
  }
  const cabem = Math.max(0, 6 - conhecidos.length);
  restantes += Math.max(0, outros.length - cabem);
  return { campos: [...conhecidos, ...outros.slice(0, cabem)], restantes };
}
