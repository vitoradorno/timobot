// Adaptado de Hermes Agent (MIT): agent/agent_runtime_helpers.py, apply_pending_steer_to_tool_results
import type { Recados, RecadoPronto } from "../recados.ts";
import fs from "node:fs";
import path from "node:path";
import type { ProvedorIa } from "../../../compartilhado/ia.ts";
import type { UsoRodada } from "../../../compartilhado/tipos.ts";
import {
  type ConteudoDeFerramenta,
  type EventoMotor,
  type FalaAnterior,
  type FerramentaDoMotor,
  LIMITE_DA_FERRAMENTA_MS,
  type PedidoRodada,
} from "../tipos.ts";
import { chamarAnthropic } from "./anthropic.ts";
import { ajustarContexto } from "./contexto.ts";
import { classificarErroRede, ehErroAborto, ErroApiProvedor, ocultarChave, tentarFluxo } from "./erros.ts";
import { criarFerramentasLocais } from "./locais.ts";
import { contextoDoModelo } from "./modelos.ts";
import { chamarOpenAi } from "./openai.ts";
import { custoDaChamada } from "./precos.ts";
import type {
  ChamadaFerramenta,
  EventoFluxoModelo,
  MensagemConversa,
  MotivoParada,
  OpcoesInternasApi,
  ParteConteudo,
} from "./tipos.ts";

const MAX_VOLTAS_PADRAO = 60;
/** Resposta cortada no tamanho continua sozinha, mas não para sempre. */
const MAX_CONTINUACOES = 3;

const AVISO_ULTIMA_VOLTA =
  "[Aviso do Timobot: esta rodada chegou ao limite de passos. Responda agora para a pessoa com o que já tem, conte o que ficou faltando e não use mais ferramentas.]";
const AVISO_CORTADA =
  "[Aviso do Timobot: a sua resposta foi cortada no limite de tamanho. Continue exatamente de onde parou, sem repetir nada.]";
const AVISO_CORTADA_NO_PEDIDO =
  "[Aviso do Timobot: o seu pedido de ferramenta foi cortado no limite de tamanho e não rodou. Refaça em partes menores.]";
const MAX_BYTES_IMAGEM_ANEXO = 10 * 1024 * 1024;

const EXTENSOES_IMAGEM: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

const FERRAMENTAS_BOT_SO_LEITURA = new Set([
  "listar_rotinas",
  "listar_memorias",
  "ler_habilidade",
  "listar_bots",
  "computador_ler",
  "computador_foto",
  "computador_tela",
]);

function ehFerramentaBotSomenteLeitura(nome: string): boolean {
  if (FERRAMENTAS_BOT_SO_LEITURA.has(nome)) return true;
  return /^(listar|ler|buscar|consultar)_/.test(nome);
}

function carregarAnexosImagem(anexos: string[]): ParteConteudo[] {
  const partes: ParteConteudo[] = [];
  for (const caminho of anexos) {
    const ext = path.extname(caminho).toLowerCase();
    const mime = EXTENSOES_IMAGEM[ext];
    if (!mime) continue;
    try {
      const stat = fs.statSync(caminho);
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BYTES_IMAGEM_ANEXO) continue;
      const dadosBase64 = fs.readFileSync(caminho).toString("base64");
      partes.push({ tipo: "imagem", mime, dadosBase64 });
    } catch {
      // Ignora anexo ilegível para não interromper a rodada.
    }
  }
  return partes;
}

function montarMensagensIniciais(
  historico: FalaAnterior[] | undefined,
  mensagemAtual: string,
  anexos: string[],
): MensagemConversa[] {
  const mensagens: MensagemConversa[] = [];

  for (const fala of historico ?? []) {
    const texto = fala.texto.trim();
    if (!texto) continue;
    if (fala.autor === "bot") {
      mensagens.push({ papel: "assistente", texto, chamadas: [] });
    } else if (fala.autor === "outro_bot") {
      const prefixo = fala.nome ? `[${fala.nome}]: ` : "";
      mensagens.push({ papel: "usuario", conteudo: [{ tipo: "texto", texto: `${prefixo}${texto}` }] });
    } else if (fala.autor === "sistema") {
      mensagens.push({ papel: "usuario", conteudo: [{ tipo: "texto", texto: `[Sistema]: ${texto}` }] });
    } else {
      const prefixo = fala.nome ? `${fala.nome}: ` : "";
      mensagens.push({ papel: "usuario", conteudo: [{ tipo: "texto", texto: `${prefixo}${texto}` }] });
    }
  }

  const partesAtuais: ParteConteudo[] = [{ tipo: "texto", texto: mensagemAtual }];
  partesAtuais.push(...carregarAnexosImagem(anexos));
  mensagens.push({ papel: "usuario", conteudo: partesAtuais });

  return mensagens;
}

function converterResultadoFerramenta(conteudo: ConteudoDeFerramenta[]): {
  partes: ParteConteudo[];
  resumo: string;
} {
  const partes: ParteConteudo[] = [];
  const textosResumo: string[] = [];

  for (const item of conteudo) {
    if (item.type === "text") {
      partes.push({ tipo: "texto", texto: item.text });
      if (item.text.trim()) textosResumo.push(item.text.trim());
    } else {
      partes.push({ tipo: "imagem", mime: item.mimeType, dadosBase64: item.data });
      textosResumo.push("[imagem]");
    }
  }

  if (partes.length === 0) {
    partes.push({ tipo: "texto", texto: "(concluído sem saída)" });
  }

  return {
    partes,
    resumo: textosResumo.join(" ").slice(0, 160),
  };
}

function criarSinalFerramenta(sinalRodada: AbortSignal): { sinal: AbortSignal; limpar: () => void } {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("Tempo limite da ferramenta excedido.")), LIMITE_DA_FERRAMENTA_MS);
  timer.unref?.();

  const aoAbortar = () => ctrl.abort(sinalRodada.reason);
  if (sinalRodada.aborted) {
    ctrl.abort(sinalRodada.reason);
  } else {
    sinalRodada.addEventListener("abort", aoAbortar, { once: true });
  }

  return {
    sinal: ctrl.signal,
    limpar: () => {
      clearTimeout(timer);
      sinalRodada.removeEventListener("abort", aoAbortar);
    },
  };
}

function agruparEmLotesDeExecucao(
  chamadas: ChamadaFerramenta[],
  ehLeitura: (nome: string) => boolean,
): Array<{ paralelo: boolean; itens: ChamadaFerramenta[] }> {
  const lotes: Array<{ paralelo: boolean; itens: ChamadaFerramenta[] }> = [];

  for (const ch of chamadas) {
    const leitura = !ch.erroParse && ehLeitura(ch.nome);
    const ultimo = lotes[lotes.length - 1];
    if (leitura && ultimo && ultimo.paralelo) {
      ultimo.itens.push(ch);
    } else {
      lotes.push({ paralelo: leitura, itens: [ch] });
    }
  }

  return lotes;
}

export async function* rodarLacoApi(
  p: PedidoRodada,
  credencial: { provedor: ProvedorIa; chave: string; endereco: string | null },
  modelo: string,
  opcoes?: OpcoesInternasApi,
  recados?: Recados,
): AsyncGenerator<EventoMotor> {
  let maxVoltas = Math.max(1, opcoes?.maxVoltas ?? MAX_VOLTAS_PADRAO);
  const locais = criarFerramentasLocais(p.pasta, {
    webLiberados: opcoes?.webLiberados,
    resolverDns: opcoes?.resolverDns,
    webMaxBytes: opcoes?.webMaxBytes,
    webTimeoutMs: opcoes?.webTimeoutMs,
    conferirWeb: p.ferramentas?.conferirWeb,
  });

  const ferramentasExternas = p.ferramentas?.listar() ?? [];
  const nomesExternos = new Set(ferramentasExternas.map((f) => f.nome));
  const ferramentasCompletas: FerramentaDoMotor[] = [
    ...ferramentasExternas,
    ...locais.listar().filter((f) => !nomesExternos.has(f.nome)),
  ];

  const ehSomenteLeitura = (nome: string): boolean => {
    if (nomesExternos.has(nome)) return ehFerramentaBotSomenteLeitura(nome);
    return locais.ehSomenteLeitura(nome);
  };

  const mensagens = montarMensagensIniciais(p.historico, p.mensagem, p.anexos);
  let limiteContexto = opcoes?.limiteContextoTokens ?? contextoDoModelo(modelo);

  const usoTotal: UsoRodada = { entrada: 0, saida: 0, cache: 0, custoUsd: 0 };
  let recebeuAlgumUso = false;
  let blocoTextoAberto = false;

  const chamarProvedor = (
    sistemaVolta: string,
    mensagensVolta: MensagemConversa[],
    volta: { semUsarFerramentas: boolean; semRaciocinioAntigo: boolean },
  ): AsyncIterable<EventoFluxoModelo> => {
    const pedido = {
      provedor: credencial.provedor,
      chave: credencial.chave,
      endereco: credencial.endereco,
      modelo,
      sistema: sistemaVolta,
      mensagens: mensagensVolta,
      // A lista não muda no meio da rodada: trocar apagaria o cache e o raciocínio que o modelo já fez.
      ferramentas: ferramentasCompletas,
      ...volta,
      esforco: p.esforco,
      sinal: p.sinal,
      ...(opcoes?.buscar ? { buscar: opcoes.buscar } : {}),
    };
    return credencial.provedor === "anthropic" ? chamarAnthropic(pedido) : chamarOpenAi(pedido);
  };

  const executarUmaFerramenta = async (
    ch: ChamadaFerramenta,
  ): Promise<{ ok: boolean; resumo: string; partes: ParteConteudo[] }> => {
    if (ch.erroParse) {
      return {
        ok: false,
        resumo: ch.erroParse.slice(0, 160),
        partes: [
          {
            tipo: "texto",
            texto: `Erro ao ler os argumentos da ferramenta ${ch.nome}: ${ch.erroParse} Corrija o JSON e tente novamente.`,
          },
        ],
      };
    }

    const { sinal, limpar } = criarSinalFerramenta(p.sinal);
    try {
      const res = nomesExternos.has(ch.nome) && p.ferramentas
        ? await p.ferramentas.chamar(ch.nome, ch.argumentos, sinal)
        : locais.possui(ch.nome)
          ? await locais.chamar(ch.nome, ch.argumentos, sinal)
          : {
              conteudo: [{ type: "text" as const, text: `Ferramenta desconhecida: ${ch.nome}` }],
              erro: true,
            };
      const convertido = converterResultadoFerramenta(res.conteudo);
      return { ok: !res.erro, resumo: convertido.resumo, partes: convertido.partes };
    } catch (erro) {
      if (ehErroAborto(erro, p.sinal)) {
        throw erro;
      }
      const msg = ocultarChave(erro instanceof Error ? erro.message : "Erro ao executar ferramenta.", credencial.chave);
      return { ok: false, resumo: msg.slice(0, 160), partes: [{ tipo: "texto", texto: msg }] };
    } finally {
      limpar();
    }
  };

  const fila: RecadoPronto[] = [];
  const fechar = recados?.abrir(p, r => { fila.push(r); return true; });
  let encurtou = false;
  let continuacoes = 0;
  let incompleta = false;

  try {
    for (let volta = 1; volta <= maxVoltas; volta++) {
      if (p.sinal.aborted) return;

      const ehUltimaVolta = volta === maxVoltas;
      if (ehUltimaVolta && volta > 1) {
        mensagens.push({ papel: "usuario", conteudo: [{ tipo: "texto", texto: AVISO_ULTIMA_VOLTA }] });
      }

      // Uma fala só mantém o lote inteiro mesmo se o ajuste de contexto cortar mensagens antigas.
      const loteRecados = fila.splice(0);
      if (loteRecados.length) {
        const conteudo: ParteConteudo[] = [];
        for (const r of loteRecados) {
          conteudo.push({ tipo: "texto", texto: r.texto });
          for (const i of r.imagens) conteudo.push({ tipo: "imagem", ...i });
        }
        mensagens.push({ papel: "usuario", conteudo });
      }
      let textoVolta = "";
      let chamadasVolta: ChamadaFerramenta[] = [];
      let brutoVolta: unknown;
      let motivo: MotivoParada = "fim";
      let reduziuPorEstouro = false;

      while (true) {
        const ajustado = ajustarContexto({
          sistema: p.sistema,
          mensagens,
          ferramentas: ferramentasCompletas,
          limiteTokens: limiteContexto,
        });
        // Depois de encurtar uma vez, a conversa que vai não é mais a que gerou o raciocínio guardado.
        encurtou ||= ajustado.cortado;

        let emitiuNestaChamada = false;
        textoVolta = "";
        chamadasVolta = [];
        brutoVolta = undefined;
        motivo = "fim";

        try {
          const fluxo = tentarFluxo(
            () =>
              chamarProvedor(ajustado.sistema, ajustado.mensagens, {
                semUsarFerramentas: ehUltimaVolta,
                semRaciocinioAntigo: encurtou,
              }),
            {
              chave: credencial.chave,
              sinal: p.sinal,
              atrasoBaseMs: opcoes?.atrasoBaseMs,
              atrasoMaximoMs: opcoes?.atrasoMaximoMs,
            },
          );

          for await (const ev of fluxo) {
            if (p.sinal.aborted) return;

            // Só o primeiro evento da resposta confirma que o provedor aceitou a chamada.
            for (const r of loteRecados.splice(0)) yield { tipo: "recado", id: r.id };
            if (ev.tipo === "texto") {
              emitiuNestaChamada = true;
              blocoTextoAberto = true;
              textoVolta += ev.acrescimo;
              yield { tipo: "texto", acrescimo: ev.acrescimo };
            } else if (ev.tipo === "nota") {
              emitiuNestaChamada = true;
              if (blocoTextoAberto) yield { tipo: "texto.fim" };
              blocoTextoAberto = false;
              yield { tipo: "texto", acrescimo: ev.texto };
              yield { tipo: "texto.fim" };
            } else if (ev.tipo === "chamada") {
              emitiuNestaChamada = true;
              chamadasVolta.push(ev.chamada);
            } else if (ev.tipo === "bruto") {
              brutoVolta = ev.bruto;
            } else if (ev.tipo === "uso") {
              recebeuAlgumUso = true;
              usoTotal.entrada += ev.uso.entrada;
              usoTotal.saida += ev.uso.saida;
              usoTotal.cache += ev.uso.cacheLeitura + ev.uso.cacheEscrita;
              usoTotal.custoUsd += custoDaChamada(credencial.provedor, modelo, ev.uso);
            } else {
              motivo = ev.motivo;
            }
          }
          break;
        } catch (erro) {
          if (ehErroAborto(erro, p.sinal)) return;
          if (erro instanceof ErroApiProvedor && erro.contextoExcedido && !emitiuNestaChamada && !reduziuPorEstouro) {
            reduziuPorEstouro = true;
            limiteContexto = Math.max(1024, Math.floor(limiteContexto * 0.5));
            continue;
          }
          throw erro;
        }
      }

      if (p.sinal.aborted) return;

      if (motivo === "filtro") {
        if (blocoTextoAberto) yield { tipo: "texto.fim" };
        blocoTextoAberto = false;
        if (recebeuAlgumUso) yield { tipo: "uso", uso: usoTotal };
        yield {
          tipo: "erro",
          texto:
            "O provedor da IA recusou este pedido pelas regras de segurança dele. Reescreva de outro jeito ou escolha outro modelo para este bot.",
          codigo: "outro",
        };
        return;
      }

      const cortada = motivo === "tamanho" && chamadasVolta.length === 0;
      const continuar = cortada && !ehUltimaVolta && continuacoes < MAX_CONTINUACOES;

      // Texto cortado que vai continuar fica no mesmo balão.
      if (blocoTextoAberto && !(continuar && textoVolta.trim())) {
        blocoTextoAberto = false;
        yield { tipo: "texto.fim" };
      }

      if (continuar) {
        continuacoes += 1;
        if (textoVolta || brutoVolta) {
          mensagens.push({ papel: "assistente", texto: textoVolta, chamadas: [], bruto: brutoVolta });
        }
        mensagens.push({
          papel: "usuario",
          conteudo: [{ tipo: "texto", texto: textoVolta.trim() ? AVISO_CORTADA : AVISO_CORTADA_NO_PEDIDO }],
        });
        continue;
      }

      if (!chamadasVolta.length && fila.length) {
        if (textoVolta || brutoVolta) mensagens.push({ papel: "assistente", texto: textoVolta, chamadas: [], bruto: brutoVolta });
        if (ehUltimaVolta) maxVoltas++;
        continue;
      }
      if (chamadasVolta.length === 0 || ehUltimaVolta) {
        // Ainda cortada e sem mais continuações: o que saiu fica, mas não vale como resposta pronta.
        incompleta = cortada;
        break;
      }

      mensagens.push({
        papel: "assistente",
        texto: textoVolta,
        chamadas: chamadasVolta,
        bruto: brutoVolta,
      });

      const lotes = agruparEmLotesDeExecucao(chamadasVolta, ehSomenteLeitura);

      for (const lote of lotes) {
        if (p.sinal.aborted) return;

        for (const ch of lote.itens) {
          yield {
            tipo: "passo",
            id: ch.id,
            ferramenta: ch.nome,
            entrada: ch.argumentos,
          };
        }

        const resultados = lote.paralelo
          ? await Promise.all(lote.itens.map((ch) => executarUmaFerramenta(ch)))
          : await (async () => {
              const lista: Array<{ ok: boolean; resumo: string; partes: ParteConteudo[] }> = [];
              for (const ch of lote.itens) {
                if (p.sinal.aborted) break;
                lista.push(await executarUmaFerramenta(ch));
              }
              return lista;
            })();

        if (p.sinal.aborted) return;

        for (let i = 0; i < resultados.length; i++) {
          const ch = lote.itens[i];
          const res = resultados[i];
          yield {
            tipo: "passo.fim",
            id: ch.id,
            ok: res.ok,
            resumo: res.resumo,
          };
          mensagens.push({
            papel: "ferramenta",
            chamadaId: ch.id,
            nome: ch.nome,
            conteudo: res.partes,
            erro: !res.ok,
          });
        }
      }
    }

    fechar?.();
    if (!p.sinal.aborted && recebeuAlgumUso) {
      yield { tipo: "uso", uso: usoTotal };
    }
    if (!p.sinal.aborted && incompleta) {
      yield {
        tipo: "erro",
        texto: "A resposta ficou grande demais e parou antes do fim. Peça para continuar ou divida o pedido em partes.",
        codigo: "outro",
      };
    }
  } catch (erro) {
    if (ehErroAborto(erro, p.sinal)) return;
    if (blocoTextoAberto) {
      blocoTextoAberto = false;
      yield { tipo: "texto.fim" };
    }
    const classificado = classificarErroRede(erro, credencial.chave, false);
    if (recebeuAlgumUso) yield { tipo: "uso", uso: usoTotal };
    if (classificado.codigo === "limite" && classificado.voltaEm) {
      yield { tipo: "limites", limites: [{ nome: "Provedor", usado: 1, zeraEm: classificado.voltaEm }] };
    }
    yield {
      tipo: "erro",
      texto: ocultarChave(classificado.message, credencial.chave),
      codigo: classificado.codigo,
    };
  } finally {
    fechar?.();
  }
}
