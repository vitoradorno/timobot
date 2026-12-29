import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Anexo } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import type { Biblioteca } from "../biblioteca.ts";
import type { GerenciadorAprovacoes } from "../cerebro/aprovacoes.ts";
import { extrairAnexosCaminhos, type GerenciadorRodadas } from "../cerebro/rodadas.ts";
import type { ConfigServidor } from "../config.ts";
import { atendendo } from "../dados/leitura.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import type { EventoMensagemCanal } from "../gatilhos/contratos.ts";
import { LIMITE_ANEXO_BYTES } from "./pareamento.ts";
import type { ItemParaEnviar } from "./roteamento.ts";
import type { AnexoCanal, PonteDosBots } from "./tipos.ts";

export interface DependenciasDaPonte {
  config: ConfigServidor;
  existeBot: (botId: string) => boolean;
  repoMensagens: RepoMensagens;
  barramento: Barramento;
  rodadas: Pick<GerenciadorRodadas, "enfileirar" | "pararConversa" | "pararParaOuvir">;
  aprovacoes: Pick<GerenciadorAprovacoes, "decidir">;
  /** avisa as rotinas que esperam mensagem de canal */
  aoChegarDeCanal?: (evento: EventoMensagemCanal) => void;
}

/** Quem não pode aprovar pedidos conversa com o bot, mas o que escreve não vale como ordem de quem é dono dele. */
const pedidoDeFora = (confiavel: boolean) => (confiavel ? {} : { pedidoDaPessoa: "", deFora: true });

/** O que os canais pedem do resto do espaço: a mensagem entra na mesma conversa que a tela mostra. */
export function criarPonteDosBots(d: DependenciasDaPonte): PonteDosBots {
  return {
    async receber({ canal, contato, texto, textoDaPessoa, remetente, anexos }) {
      if (!d.existeBot(canal.botId)) throw new Error("O bot deste canal não existe mais. Avise quem administra o Timobot.");
      const guardados = anexos.map((a) => guardarAnexo(d, a));
      const conversaId = canal.botId;
      const quem = remetente ? `${remetente} (${contato.nome})` : contato.nome;
      const mensagem = d.repoMensagens.criar({
        conversaId,
        autor: "voce",
        botId: null,
        tipo: "texto",
        texto: textoDaPessoa,
        anexos: guardados,
        canal: { canalId: canal.id, tipo: canal.tipo, contato: quem, contatoId: contato.id, textoMarcado: texto },
      });
      d.barramento.emitir({ tipo: "mensagem", mensagem });
      d.aoChegarDeCanal?.({
        canalId: canal.id,
        tipoCanal: canal.tipo,
        contato: quem,
        texto: textoDaPessoa,
        em: mensagem.criadaEm,
      });
      // Quem escreve de fora não é nenhuma conta do app.
      atendendo(null, () =>
        d.rodadas.enfileirar({
          conversaId,
          mensagemId: mensagem.id,
          contatoId: contato.id,
          botId: canal.botId,
          origem: "conversa",
          mensagem: texto,
          ...pedidoDeFora(contato.tipo === "pessoa" && contato.podeAprovar),
          anexos: extrairAnexosCaminhos(guardados, (id) => d.repoMensagens.buscarAnexo(id), d.config.pastaAnexos),
          pedidosSemResposta: d.rodadas.pararParaOuvir(canal.botId, conversaId),
        }),
      );
      return { mensagemId: mensagem.id };
    },

    async responder({ mensagemId, opcoes, permitir, confiavel }) {
      if (typeof permitir === "boolean") {
        atendendo(null, () => d.aprovacoes.decidir(mensagemId, permitir, "vez"));
        return;
      }
      const original = d.repoMensagens.buscar(mensagemId);
      // Já respondida no app: o botão do celular chegou tarde.
      if (!opcoes?.length || !original?.pergunta || original.pergunta.respostas !== null) return;
      const atualizada = d.repoMensagens.atualizarPergunta(mensagemId, { ...original.pergunta, respostas: opcoes });
      if (atualizada) d.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });
      const rotulos = opcoes.map((o) => original.pergunta!.opcoes.find((x) => x.id === o)?.rotulo ?? o);
      const botId = original.botId ?? original.conversaId;
      atendendo(null, () =>
        d.rodadas.enfileirar({
          conversaId: original.conversaId,
          botId,
          origem: "conversa",
          mensagem: `Resposta à pergunta "${original.pergunta!.titulo}": ${rotulos.join(", ")}`,
          ...pedidoDeFora(confiavel === true),
        }),
      );
    },

    parar: (botId) => d.rodadas.pararConversa(botId),

    ouvir: (fn) => d.barramento.ouvir(fn),
  };
}

function guardarAnexo(d: DependenciasDaPonte, anexo: AnexoCanal): Anexo {
  if (anexo.bytes.length > LIMITE_ANEXO_BYTES) throw new Error("Esse arquivo passa de 20 MB.");
  const id = `an_${crypto.randomBytes(6).toString("hex")}`;
  const nome = path.basename(anexo.nome.replace(/\\/g, "/")).trim().slice(-120) || "anexo";
  const arquivo = `${id}_${nome.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  fs.writeFileSync(path.join(d.config.pastaAnexos, arquivo), anexo.bytes);
  const reg = d.repoMensagens.criarAnexo({ id, nome, mime: anexo.mime, tamanho: anexo.bytes.length, caminho: arquivo });
  return { id: reg.id, nome: reg.nome, mime: reg.mime, tamanho: reg.tamanho, url: reg.url };
}

/** O que os canais precisam ler para mandar um arquivo do bot para fora. */
export function leitoresDeArquivo(d: { config: ConfigServidor; repoMensagens: RepoMensagens; biblioteca: Biblioteca }): {
  lerAnexo: (anexo: Anexo) => Promise<Buffer | null>;
  lerItem: (itemId: string) => Promise<ItemParaEnviar | null>;
} {
  return {
    lerAnexo: async (anexo) => {
      const reg = d.repoMensagens.buscarAnexo(anexo.id);
      return reg ? fs.promises.readFile(path.join(d.config.pastaAnexos, path.basename(reg.caminho))) : null;
    },
    lerItem: async (itemId) => {
      const item = d.biblioteca.buscar(itemId);
      if (!item) return null;
      const base = { nome: item.nome, mime: item.mime };
      if (item.tipo === "pagina" || item.tamanho > LIMITE_ANEXO_BYTES) return { ...base, bytes: null };
      const alvo = d.biblioteca.resolverArquivo(itemId);
      return alvo ? { ...base, bytes: await fs.promises.readFile(alvo.caminho) } : null;
    },
  };
}
