import path from "node:path";
import { explicarTrava } from "../cerebro/trava.ts";
import { type AcaoDeMouse, type AcaoDeTeclado, type JanelaAberta, PROGRAMAS_DA_MESA } from "./caixa/tipos.ts";
import type { ConteudoFerramentaComputador, ResultadoFerramentaComputador } from "./ferramentas.ts";
import { anotarPaginaLida, dadosEmRisco, type ServicosDaNavegacao, type TarefaNoNavegador } from "./navegacao.ts";
import { PessoaNoControle } from "./navegador.ts";
import { obterGerenciadorAjuda } from "./ajuda.ts";
import { prepararRede } from "./rede-da-tarefa.ts";

const NOME_DO_PROGRAMA: Record<(typeof PROGRAMAS_DA_MESA)[number], string> = {
  arquivos: "os arquivos",
  terminal: "o terminal",
  notas: "o bloco de notas",
};

function erroTexto(texto: string): ResultadoFerramentaComputador {
  return { conteudo: [{ type: "text", text: texto }], erro: true };
}

/** O navegador e o terminal têm ferramentas próprias, com licença e aviso. Pela tela, só com a pessoa deixando. */
export function janelaVigiada({ programa, titulo = "" }: { programa: string; titulo?: string }): "navegador" | "terminal" | null {
  if (/chrom|navegador/i.test(programa) || /chrome|chromium/i.test(titulo)) return "navegador";
  return /term|console|konsole/i.test(programa) ? "terminal" : null;
}

/** Atalhos da área de trabalho que abrem lançador, menu de janela ou terminal fora do controle da ferramenta. */
export function atalhoDoSistema(combinacao: string): boolean {
  const partes = combinacao
    .trim()
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (partes.length === 0) return false;
  const norm = partes.map((p) => {
    if (p === "control" || p === "ctrl_l" || p === "ctrl_r") return "ctrl";
    if (p === "alt_l" || p === "alt_r") return "alt";
    if (/^(?:super|meta|cmd|command|win|windows)(?:_[lr])?$/.test(p)) return "super";
    if (p === "espaco") return "space";
    return p;
  });
  const set = new Set(norm);
  if (set.has("super")) return true;
  if (set.has("ctrl") && set.has("alt")) return true;
  if (set.has("alt") && (set.has("f2") || set.has("space"))) return true;
  return false;
}

const NOMES_DE_TECLA: Record<string, string> = {
  down: "seta para baixo",
  up: "seta para cima",
  left: "seta para a esquerda",
  right: "seta para a direita",
  return: "Enter",
  escape: "Esc",
  space: "Espaço",
  backspace: "Apagar",
  delete: "Delete",
  prior: "Page Up",
  page_up: "Page Up",
  next: "Page Down",
  page_down: "Page Down",
  control: "Ctrl",
};

/** "ctrl+shift+s" vira "Ctrl+Shift+S" e "Down" vira "seta para baixo", para quem acompanha pela conversa. */
export const nomeDaTecla = (combinacao: string): string =>
  combinacao
    .split("+")
    .map((p) => NOMES_DE_TECLA[p.trim().toLowerCase()] ?? p.trim().charAt(0).toUpperCase() + p.trim().slice(1))
    .join("+");

function formatarJanelas(janelas: JanelaAberta[]): string {
  if (janelas.length === 0) return "Janelas abertas: nenhuma.";
  const linhas = janelas.map(
    (j) => `- ${j.id} [${j.programa}] "${j.titulo}"${j.ativa ? " (ativa)" : ""}`,
  );
  return `Janelas abertas (${janelas.length}):\n${linhas.join("\n")}`;
}

function definirAtividade(servicos: ServicosDaNavegacao, botId: string, atividade: string): void {
  const vivo = servicos.repoBots.estadoVivo(botId);
  if (vivo.estado !== "esperando" && (vivo.estado !== "trabalhando" || vivo.atividade !== atividade)) {
    const bot = servicos.repoBots.definirEstadoVivo(botId, "trabalhando", atividade);
    if (bot) servicos.barramento.emitir({ tipo: "bot", bot });
  }
}

async function esperarSePessoaNoControle(
  servicos: ServicosDaNavegacao,
  tarefa: TarefaNoNavegador,
  sinal: AbortSignal,
): Promise<boolean> {
  if (servicos.computadores.resumo(tarefa.botId).controle !== "voce") return true;
  const bot = servicos.repoBots.definirEstadoVivo(tarefa.botId, "esperando", "Esperando você devolver o computador");
  if (bot) servicos.barramento.emitir({ tipo: "bot", bot });
  const devolveu = await servicos.computadores.aguardarControle(tarefa.botId, sinal);
  if (devolveu && !sinal.aborted) {
    const voltou = servicos.repoBots.definirEstadoVivo(tarefa.botId, "trabalhando", "Continuando");
    if (voltou) servicos.barramento.emitir({ tipo: "bot", bot: voltou });
  }
  return devolveu;
}

async function devolverFotoDaMesa(
  servicos: ServicosDaNavegacao,
  tarefa: TarefaNoNavegador,
  sinal: AbortSignal,
): Promise<ResultadoFerramentaComputador> {
  const { botId } = tarefa;
  // O navegador aparece na foto com a conta em que a pessoa entrou.
  anotarPaginaLida(servicos, tarefa, servicos.computadores.resumo(botId).endereco);
  const foto = await servicos.computadores.fotoDaMesa(botId, { lado: 1280, qualidade: 75, aguardarVaga: true, sinal });
  const janelas = await servicos.computadores.janelasDaMesa(botId, { aguardarVaga: true, sinal }).catch(() => [] as JanelaAberta[]);
  const cabecalho = [
    `Área de trabalho: ${foto.larguraTela}×${foto.alturaTela} (foto ${foto.largura}×${foto.altura}, escala ${foto.escala.toFixed(2)}).`,
    formatarJanelas(janelas),
  ].join("\n");
  const conteudo: ConteudoFerramentaComputador[] = [
    { type: "text", text: cabecalho },
    { type: "image", data: foto.jpeg.toString("base64"), mimeType: "image/jpeg" },
  ];
  return { conteudo };
}

const USE_AS_FERRAMENTAS = {
  navegador:
    "Isto cai na janela do navegador. Use computador_clicar, computador_digitar ou computador_entrar. Se precisar mesmo fazer pela tela, chame de novo com confirmar: true para pedir licença.",
  terminal:
    "Isto cai na janela do terminal. Rode comandos com computador_terminal, que mostra o comando e a saída. Se precisar mesmo digitar nela, chame de novo com confirmar: true para pedir licença.",
};

interface PedidoPelaTela {
  confirmar: boolean;
  sinal: AbortSignal;
  desistencia?: AbortSignal;
}

/** Pela tela não dá para saber em que botão o clique cai: a pessoa vê a foto e decide, sempre só desta vez. */
async function pedirPelaTela(
  servicos: ServicosDaNavegacao,
  tarefa: TarefaNoNavegador,
  pedido: Pick<PedidoPelaTela, "sinal" | "desistencia"> & {
    onde: "navegador" | "terminal";
    titulo: string;
    detalhe: string;
    entrada: Record<string, unknown>;
    ponto?: { x: number; y: number };
  },
): Promise<string | null> {
  const foto = await servicos.computadores.fotoDaMesa(tarefa.botId, { lado: 1280, qualidade: 65, sinal: pedido.sinal });
  const emRisco = dadosEmRisco(servicos, tarefa.dados);
  const canto = pedido.ponto && {
    x: Math.max(0, Math.min(1, pedido.ponto.x / Math.max(1, foto.larguraTela)) - 0.02),
    y: Math.max(0, Math.min(1, pedido.ponto.y / Math.max(1, foto.alturaTela)) - 0.025),
  };
  const decisao = await servicos.aprovacoes.solicitar({
    ...tarefa,
    desistencia: pedido.desistencia,
    ferramenta: `mesa:${pedido.onde}`,
    entrada: pedido.entrada,
    descricao: { titulo: pedido.titulo, detalhe: pedido.detalhe },
    motivo: emRisco.length > 0 ? explicarTrava(emRisco) : undefined,
    comDados: emRisco.length > 0,
    semRegra: true,
    alcances: [],
    foto: {
      jpeg: foto.jpeg,
      alvo: canto ? { ...canto, largura: Math.min(0.04, 1 - canto.x), altura: Math.min(0.05, 1 - canto.y) } : null,
    },
  });
  return decisao.behavior === "deny" ? decisao.message : null;
}

async function conferirPontos(
  servicos: ServicosDaNavegacao,
  tarefa: TarefaNoNavegador,
  { pontos, acao, colar, ...pedido }: PedidoPelaTela & { pontos: Array<{ x: number; y: number }>; acao: string; colar: boolean },
): Promise<string | null> {
  const { computadores } = servicos;
  let onde: "navegador" | "terminal" | null = null;
  let titulo = "";
  try {
    const janelas = await computadores.janelasDaMesa(tarefa.botId, { aguardarVaga: true, sinal: pedido.sinal });
    const navegador = janelas.find((j) => janelaVigiada(j) === "navegador");
    for (const ponto of pontos) {
      const embaixo = await computadores.janelaNoPonto(tarefa.botId, ponto, { sinal: pedido.sinal });
      const janela = janelas.find((j) => j.id === embaixo.id) ?? { programa: embaixo.programa, titulo: "" };
      // Menu ou aviso solto, sem dono conhecido: com o navegador aberto, pode ser dele.
      const vigiada = janelaVigiada(janela) ?? (!embaixo.programa && navegador ? "navegador" : null);
      // No terminal, clique esquerdo só escolhe a janela; botão do meio e direito podem colar ou abrir menu para colar.
      if (!vigiada || (vigiada === "terminal" && !colar)) continue;
      onde = vigiada;
      titulo = janela.titulo || navegador?.titulo || "";
    }
  } catch (erro) {
    if (erro instanceof PessoaNoControle) throw erro;
    return "Não consegui ver que janela está nesse ponto, e por segurança não cliquei. Olhe de novo com computador_tela.";
  }
  if (!onde) return null;
  if (!pedido.confirmar) return USE_AS_FERRAMENTAS[onde];
  const ponto = acao === "arrastar" ? (pontos[1] ?? pontos[0]) : pontos[0];
  return pedirPelaTela(servicos, tarefa, {
    ...pedido,
    onde,
    ponto,
    titulo: onde === "navegador" ? "Clicar pela tela no navegador?" : "Usar o mouse pela tela no terminal?",
    detalhe: `O bot quer ${acao === "arrastar" ? "arrastar até" : "clicar no"} ponto marcado na foto${titulo ? `, na janela "${titulo}"` : ""}.`,
    entrada: { acao, ...ponto, ...(acao === "arrastar" ? { de: pontos[0], ate: pontos[1] } : {}), janela: titulo },
  });
}

async function conferirTeclado(
  servicos: ServicosDaNavegacao,
  tarefa: TarefaNoNavegador,
  { texto, tecla, ...pedido }: PedidoPelaTela & { texto: string | null; tecla: string | null },
): Promise<string | null> {
  let ativa: JanelaAberta | undefined;
  try {
    ativa = (await servicos.computadores.janelasDaMesa(tarefa.botId, { aguardarVaga: true, sinal: pedido.sinal })).find((j) => j.ativa);
  } catch (erro) {
    if (erro instanceof PessoaNoControle) throw erro;
    return "Não consegui ver que janela está na frente, e por segurança não digitei. Olhe de novo com computador_tela.";
  }
  const onde = ativa && janelaVigiada(ativa);
  if (!ativa || !onde) return null;
  if (!pedido.confirmar) return USE_AS_FERRAMENTAS[onde];
  return pedirPelaTela(servicos, tarefa, {
    ...pedido,
    onde,
    titulo: `Digitar pela tela no ${onde}?`,
    detalhe: texto
      ? `O bot quer escrever o texto abaixo na janela "${ativa.titulo}".`
      : `O bot quer apertar "${tecla}" na janela "${ativa.titulo}".`,
    entrada: { ...(texto ? { texto } : { tecla }), janela: ativa.titulo },
  });
}

export async function executarFerramentaMesa(
  servicos: ServicosDaNavegacao,
  tarefa: TarefaNoNavegador,
  nome: string,
  args: Record<string, unknown>,
  desistencia?: AbortSignal,
  contar: (atividade: string) => void = (atividade) => definirAtividade(servicos, tarefa.botId, atividade),
): Promise<ResultadoFerramentaComputador> {
  const sinal = desistencia ? AbortSignal.any([tarefa.sinal, desistencia]) : tarefa.sinal;
  if (sinal.aborted) return erroTexto("Execução cancelada.");

  if (nome === "computador_ajuda") {
    const pedido = typeof args.pedido === "string" ? args.pedido.trim() : "";
    if (!pedido) return erroTexto("Descreva em 'pedido' o que você precisa que a pessoa faça.");
    const ajuda = obterGerenciadorAjuda(servicos);
    const res = await ajuda.pedir({
      botId: tarefa.botId,
      conversaId: tarefa.conversaId,
      rodadaId: tarefa.rodadaId,
      pedido,
      antesDeMostrar: tarefa.antesDeMostrar,
      sinal: tarefa.sinal,
      desistencia,
    });
    if (res.estado === "feito") {
      return {
        conteudo: [
          {
            type: "text",
            text: res.recado
              ? `A pessoa resolveu e deixou este recado: "${res.recado}".`
              : "A pessoa resolveu o pedido. Continue de onde parou.",
          },
        ],
      };
    }
    if (res.estado === "recusado") {
      return {
        conteudo: [
          {
            type: "text",
            text: res.recado
              ? `A pessoa não pôde fazer agora e disse: "${res.recado}".`
              : "A pessoa disse que não consegue resolver isso agora.",
          },
        ],
      };
    }
    return {
      conteudo: [{ type: "text", text: "O pedido de ajuda venceu sem resposta (30 minutos). Siga sem isso ou encerre." }],
    };
  }

  const motivo = servicos.computadores.motivoIndisponivel(tarefa.botId);
  if (motivo) return erroTexto(motivo);
  if (servicos.computadores.tipoDoBot(tarefa.botId) !== "completo") {
    return erroTexto("Esta ferramenta precisa do computador completo (Docker). Use as ferramentas do navegador.");
  }

  const devolveu = await esperarSePessoaNoControle(servicos, tarefa, sinal);
  if (sinal.aborted) return erroTexto("Execução cancelada.");
  if (!devolveu) {
    return erroTexto("A pessoa ainda está no controle do computador. Avise que você espera ela devolver.");
  }

  const soltar = servicos.computadores.segurar(tarefa.botId);
  try {
    prepararRede(servicos, tarefa);
    if (nome === "computador_tela") {
      const programa = PROGRAMAS_DA_MESA.find((p) => p === args.programa);
      const arquivo = typeof args.abrir === "string" ? args.abrir.trim() : "";
      const abrindo = arquivo ? path.posix.basename(arquivo) : programa && NOME_DO_PROGRAMA[programa];
      contar(abrindo ? `Abrindo ${abrindo}` : "Olhando a área de trabalho");
      if (typeof args.focar === "string" && args.focar.trim()) {
        await servicos.computadores.focarJanela(tarefa.botId, args.focar.trim());
      } else if (arquivo) {
        const caminho = arquivo.replace(/^\/trabalho\/?/, "");
        if (caminho.startsWith("/") || caminho.split("/").includes("..")) {
          return erroTexto("Informe um caminho relativo dentro de /trabalho.");
        }
        await servicos.computadores.abrirNaMesa(tarefa.botId, { caminho });
      } else if (programa) {
        await servicos.computadores.abrirNaMesa(tarefa.botId, { programa });
      }
      return await devolverFotoDaMesa(servicos, tarefa, sinal);
    }

    if (nome === "computador_mouse") {
      const acaoNome = typeof args.acao === "string" ? args.acao.trim().toLowerCase() : "clicar";
      const xFoto = Number(args.x);
      const yFoto = Number(args.y);
      if (!Number.isFinite(xFoto) || !Number.isFinite(yFoto)) {
        return erroTexto("Informe as coordenadas numéricas x e y da última foto.");
      }

      const ultima = servicos.computadores.ultimaFotoDaMesa(tarefa.botId);
      const escala = ultima?.escala ?? 1;
      const x = Math.max(0, Math.round(xFoto * escala));
      const y = Math.max(0, Math.round(yFoto * escala));

      const ate = { x: Math.max(0, Math.round(Number(args.ate_x) * escala)), y: Math.max(0, Math.round(Number(args.ate_y) * escala)) };
      if (acaoNome === "arrastar" && (!Number.isFinite(ate.x) || !Number.isFinite(ate.y))) {
        return erroTexto("Para arrastar, informe também ate_x e ate_y.");
      }

      // Quem recebe o clique é a janela que está embaixo do ponto, e não a que está na frente.
      if (acaoNome !== "mover" && acaoNome !== "rolar") {
        const recusa = await conferirPontos(servicos, tarefa, {
          pontos: acaoNome === "arrastar" ? [{ x, y }, ate] : [{ x, y }],
          acao: acaoNome,
          colar: args.botao === "meio" || args.botao === "direito" || acaoNome === "clique_direito",
          confirmar: args.confirmar === true,
          sinal,
          desistencia,
        });
        if (recusa) return erroTexto(recusa);
      }

      let acaoCaixa: AcaoDeMouse;
      if (acaoNome === "mover") {
        acaoCaixa = { tipo: "mover", x, y };
        contar("Movendo o ponteiro");
      } else if (acaoNome === "rolar") {
        const dir = args.direcao;
        const direcao =
          dir === "cima" || dir === "baixo" || dir === "esquerda" || dir === "direita" ? dir : "baixo";
        const passos = typeof args.passos === "number" && Number.isFinite(args.passos) ? Math.max(1, Math.min(20, Math.round(args.passos))) : 3;
        acaoCaixa = { tipo: "rolar", x, y, direcao, passos };
        contar("Rolando a janela");
      } else if (acaoNome === "arrastar") {
        acaoCaixa = { tipo: "arrastar", de: { x, y }, ate };
        contar("Arrastando na tela");
      } else {
        const botao =
          acaoNome === "clique_direito" || args.botao === "direito"
            ? "direito"
            : args.botao === "meio"
              ? "meio"
              : "esquerdo";
        const vezes: 1 | 2 | 3 =
          acaoNome === "duplo_clique" || args.vezes === 2 ? 2 : args.vezes === 3 ? 3 : 1;
        acaoCaixa = { tipo: "clicar", x, y, botao, vezes };
        contar("Clicando na tela");
      }

      await servicos.computadores.mouseNaMesa(tarefa.botId, acaoCaixa);
      return await devolverFotoDaMesa(servicos, tarefa, sinal);
    }

    if (nome === "computador_teclado") {
      const texto = typeof args.texto === "string" ? args.texto : null;
      const tecla = typeof args.tecla === "string" ? args.tecla.trim() : null;
      if (!texto && !tecla) return erroTexto("Informe texto para escrever ou tecla (ex.: ctrl+s, Enter).");
      if (tecla && atalhoDoSistema(tecla)) {
        return erroTexto(
          `O atalho do sistema "${tecla}" não é permitido pela tela. Use computador_terminal, computador_abrir ou computador_tela.`,
        );
      }

      const recusa = await conferirTeclado(servicos, tarefa, {
        texto,
        tecla,
        confirmar: args.confirmar === true,
        sinal,
        desistencia,
      });
      if (recusa) return erroTexto(recusa);

      const acaoTeclado: AcaoDeTeclado = texto ? { tipo: "escrever", texto } : { tipo: "tecla", combinacao: tecla! };
      contar(texto ? "Digitando na tela" : `Apertando ${nomeDaTecla(tecla!)}`);
      await servicos.computadores.tecladoNaMesa(tarefa.botId, acaoTeclado);
      return await devolverFotoDaMesa(servicos, tarefa, sinal);
    }

    return erroTexto(`Ferramenta desconhecida: ${nome}`);
  } catch (erro) {
    if (erro instanceof PessoaNoControle) {
      return erroTexto(erro.message);
    }
    return erroTexto(erro instanceof Error ? erro.message : "Erro ao interagir com a área de trabalho.");
  } finally {
    soltar();
  }
}
