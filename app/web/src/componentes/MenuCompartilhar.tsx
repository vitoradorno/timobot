import { Bot as IconeBot, MessageSquareText } from "lucide-react";
import type { Bot, Mensagem } from "@comum/tipos";
import { Menu } from "@/componentes/Menu";
import { api } from "@/estado/api";
import { useLoja } from "@/estado/loja";
import { baixarArquivo, limparMarcacaoChips } from "@/estado/util";

const nomeDeArquivo = (nome: string) =>
  nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "bot";

async function todasAsMensagens(conversaId: string): Promise<Mensagem[]> {
  const { modoExemplo, mensagensPorConversa } = useLoja.getState();
  if (modoExemplo) return mensagensPorConversa[conversaId] ?? [];
  let lista: Mensagem[] = [];
  let antes: string | undefined;
  for (;;) {
    const pagina = await api.mensagens(conversaId, antes, 200);
    lista = [...pagina.mensagens, ...lista];
    if (!pagina.temMais || !pagina.mensagens.length) return lista;
    antes = pagina.mensagens[0].id;
  }
}

function emTexto(m: Mensagem): string {
  if (m.pergunta) {
    const respostas = m.pergunta.respostas?.join(", ");
    return `${m.pergunta.titulo}${respostas ? `\n\nResposta: ${respostas}` : ""}`;
  }
  if (m.itemId) {
    const item = useLoja.getState().itensBiblioteca.find((i) => i.id === m.itemId);
    return `[Arquivo: ${item?.nome ?? "sem nome"}]`;
  }
  const anexos = m.anexos.map((a) => `[Anexo: ${a.nome}]`);
  return [limparMarcacaoChips(m.texto).trim(), ...anexos].filter(Boolean).join("\n");
}

function conversaEmTexto(bot: Bot, mensagens: Mensagem[]): string {
  const data = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const linhas = [`# Conversa com ${bot.nome}`, ""];
  for (const m of mensagens) {
    if (m.autor === "sistema" || m.tipo === "evento" || m.tipo === "erro" || m.tipo === "aprovacao") continue;
    const texto = emTexto(m);
    if (!texto) continue;
    linhas.push(`**${m.autor === "voce" ? "Você" : bot.nome}** (${data.format(new Date(m.criadaEm))})`, "", texto, "");
  }
  return linhas.join("\n");
}

/** O bot e a conversa saem como arquivo: nada é publicado na internet. */
export function MenuCompartilhar({ bot, conversaId = bot.id }: { bot: Bot; conversaId?: string }) {
  const modoExemplo = useLoja((s) => s.modoExemplo);
  const notificar = useLoja((s) => s.notificar);

  const tentar = async (fazer: () => Promise<void>, certo: string) => {
    try {
      await fazer();
      notificar("Pronto", certo);
    } catch (e) {
      notificar("Não deu para baixar", e instanceof Error ? e.message : "Tente de novo.");
    }
  };

  const baixarBot = () =>
    tentar(async () => {
      const pacote = modoExemplo ? bot : await api.exportarBot(bot.id);
      baixarArquivo(`${nomeDeArquivo(bot.nome)}.timobot.json`, JSON.stringify(pacote, null, 2), "application/json");
    }, `O arquivo leva as instruções, as memórias e as rotinas de ${bot.nome}. As conversas ficam de fora.`);

  const baixarConversa = () =>
    tentar(async () => {
      const texto = conversaEmTexto(bot, await todasAsMensagens(conversaId));
      baixarArquivo(`conversa-${nomeDeArquivo(bot.nome)}.md`, texto, "text/markdown");
    }, `A conversa com ${bot.nome} foi baixada.`);

  return (
    <Menu
      alinhar="end"
      largura={230}
      gatilho={
        <button type="button" className="tb-btn-compartilhar">
          Compartilhar
        </button>
      }
      itens={[
        { rotulo: "Baixar este bot", icone: <IconeBot size={15} />, aoClicar: () => void baixarBot() },
        { rotulo: "Baixar a conversa", icone: <MessageSquareText size={15} />, aoClicar: () => void baixarConversa() },
      ]}
    />
  );
}
