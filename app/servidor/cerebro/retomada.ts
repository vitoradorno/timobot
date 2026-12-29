import type { Mensagem } from "../../compartilhado/tipos.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import type { LinhaContexto } from "../dados/sessoes.ts";
import type { FalaAnterior } from "../motores/tipos.ts";

function resumir(m: Mensagem, l: LinhaContexto): string {
  if (m.pergunta) {
    const p = m.pergunta;
    const opcoes = p.respostas?.map((id) => p.opcoes.find((o) => o.id === id)?.rotulo ?? id);
    const detalhe = p.opcoes[0]?.id === "continuar_ia" && p.detalhe ? " " + p.detalhe : "";
    return `perguntou “${p.titulo}”` + detalhe + (opcoes?.length ? ` e a pessoa escolheu ${opcoes.join(", ")}` : "");
  }
  if (m.aprovacao) return `pediu autorização para ${m.aprovacao.titulo} (${m.aprovacao.decisao})`;
  if (m.itemId) return `mostrou ${l.tipoItem === "pagina" ? "a página" : "o arquivo"} ${l.item ?? "da biblioteca"}`;
  if (m.evento) return [m.evento.texto, ...m.evento.itens.map((i) => i.rotulo)].join(" ");
  if (m.navegador) return m.navegador.atividade;
  const c = m.cartao;
  if (c?.tipo === "arquivos") return "entregou " + c.itens.map((i) => i.nome).join(", ");
  if (c?.tipo === "terminal") return c.comandos.map((a) => a.titulo).join(", ");
  if (c?.tipo === "ajuda") return `pediu ajuda com ${c.pedido} (${c.estado}) ${c.recado ?? ""}`;
  if (c?.tipo === "troca") return `${c.para} assumiu no lugar de ${c.de}`;
  return [m.texto, ...m.anexos.map((a) => `[anexo: ${a.nome}]`)].join(" ").trim();
}

const INICIO = "<enquanto_isso>\n";
const FIM = "\n</enquanto_isso>\n\n";
const AVISO = "As falas mais antigas foram cortadas.";
const limpar = (s: string) => s.replace(/<\/?enquanto_isso\s*>/gi, "").replace(/[\r\n]+/g, " ");

export function retomar(linhas: LinhaContexto[], mensagens: RepoMensagens, botId: string, fuso: string) {
  const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, hour: "2-digit", minute: "2-digit" });
  const historico: FalaAnterior[] = [];
  const textos: string[] = [];
  let sobra = 6000 - INICIO.length - FIM.length - AVISO.length - 1;
  let cortou = false;
  for (const l of linhas) {
    if (historico.length === 30) { cortou = true; break; }
    const m = mensagens.buscar(l.id);
    if (!m) continue;
    const autor = m.autor === "voce" ? "pessoa" : m.autor === "sistema" ? "sistema" : m.botId === botId ? "bot" : "outro_bot";
    const nome = limpar(l.rotina ? `Rotina "${l.rotina}"` : autor === "pessoa" ? m.pessoa?.nome ?? m.canal?.contato ?? "Pessoa"
      : autor === "sistema" ? "Sistema" : `${l.bot ?? "Assistente"} (bot)`).slice(0, 200);
    const prefixo = `[${hora.format(new Date(m.criadaEm))}] ${nome}: `;
    let texto = limpar(resumir(m, l));
    if (!texto) continue;
    if (prefixo.length + texto.length > sobra) {
      cortou = true;
      if (historico.length) break;
      texto = "…" + texto.slice(-(sobra - prefixo.length - 1));
    }
    textos.unshift(prefixo + texto);
    historico.unshift({ autor: l.rotina ? "outro_bot" : autor, nome, texto, em: m.criadaEm });
    sobra -= prefixo.length + texto.length + 1;
  }
  if (cortou) {
    textos.unshift(AVISO);
    if (historico.length) historico[0].texto = AVISO + "\n" + historico[0].texto;
  }
  return { historico, bloco: textos.length ? INICIO + textos.join("\n") + FIM : "" };
}
