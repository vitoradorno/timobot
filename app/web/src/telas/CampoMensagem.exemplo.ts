/**
 * Cenas do `?exemplo` para o campo, a busca e os grupos: nomes compridos, os três jeitos de conversar,
 * mais resultados do que cabem numa página de busca e arquivos subindo, prontos e recusados.
 */
import type { Bot, Grupo, Mensagem } from "@comum/tipos";

const COM_LIDER = "g_campo_lider";
const POR_MENCAO = "g_campo_mencao";

const grupo = (id: string, nome: string, membros: string[], modo: Grupo["modo"], criadoEm: string): Grupo => ({
  id,
  nome,
  membros,
  modo,
  liderId: modo === "lider" ? membros[0] : null,
  fixado: false,
  naoLidas: 0,
  rascunho: "",
  ultima: null,
  criadoEm,
});

export function exemploDoCampo(
  min: (n: number) => string,
  bots: Bot[],
  grupos: Grupo[],
  mensagensPorConversa: Record<string, Mensagem[]>,
) {
  const ids = bots.map((b) => b.id);
  if (ids.length < 2) return;
  grupos.push(
    grupo(COM_LIDER, "Atendimento da Padaria São Jorge e das duas filiais do centro", ids.slice(0, 4), "lider", min(900)),
    { ...grupo(POR_MENCAO, "Cotações", ids.slice(0, 2), "mencao", min(800)), rascunho: "Segue a lista de preços, comparem com a do mês passado." },
  );

  mensagensPorConversa[POR_MENCAO] = Array.from({ length: 64 }, (_, i) => ({
    id: `m_campo_${i}`,
    conversaId: POR_MENCAO,
    autor: i % 2 ? "bot" : "voce",
    botId: i % 2 ? ids[i % 4 === 1 ? 0 : 1] : null,
    tipo: "texto",
    texto: `Cotação ${i + 1}: farinha de trigo a R$ ${(92 + (i % 9) * 1.5).toFixed(2).replace(".", ",")} o saco, entrega em ${2 + (i % 4)} dias.`,
    citacao: null,
    anexos: [],
    pergunta: null,
    aprovacao: null,
    itemId: null,
    evento: null,
    navegador: null,
    cartao: null,
    pessoa: null,
    canal: null,
    reacao: null,
    rodadaId: null,
    parcial: false,
    criadaEm: min(700 - i),
  }));

  // Carregado depois: os envios dependem da loja, e a loja depende deste exemplo.
  void import("./CampoMensagem.envios").then(({ useEnvios, GRANDE_DEMAIS }) => {
    const envio = (chave: string, nome: string, tamanho: number, andamento: number, erro: string | null = null) => ({
      chave,
      conversaId: POR_MENCAO,
      nome,
      tamanho,
      mime: "application/pdf",
      previa: null,
      andamento,
      erro,
      anexo: andamento === 1 ? { id: chave, nome, tamanho, mime: "application/pdf", url: "" } : null,
    });
    useEnvios.setState({
      envios: [
        envio("campo_1", "Tabela de preços do fornecedor de farinha, versão revisada (2).pdf", 482_000, 1),
        envio("campo_2", "fotos_da_entrega_de_terça.zip", 18_400_000, 0.4),
        envio("campo_3", "video-da-inauguracao.mp4", 41_000_000, 0, GRANDE_DEMAIS),
      ],
    });
  });
}
