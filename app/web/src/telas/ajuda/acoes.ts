/** O que os botões "experimente" fazem no app, e a pergunta para o Timo. */
import { useLoja } from "@/estado/loja";
import { irPara } from "@/estado/rota";
import { useConta } from "@/estado/conta";
import { ID_TELA_BIBLIOTECA } from "@/telas/VisorPagina";
import type { AcaoDoManual } from "./manual";
import { fecharAjuda } from "./rota";

export const ROTULO_DA_ACAO: Record<AcaoDoManual, string> = {
  escrever: "Escrever na conversa",
  atalhos: "Ver os atalhos",
  modelos: "Abrir os modelos",
  conectores: "Abrir aplicativos",
  "novo-bot": "Criar um bot",
  grupo: "Criar um grupo",
  biblioteca: "Abrir a Biblioteca",
  paravoce: "Abrir Para você",
};

/** Só há o que fazer com o app de um espaço aberto. */
export const appAberto = () => {
  const loja = useLoja.getState();
  return Boolean(useConta.getState().espacoAbertoId) && !loja.carregando && loja.bots.length > 0;
};

export async function fazerNoApp(acao: AcaoDoManual, pedido = "") {
  await fecharAjuda();
  const loja = useLoja.getState();
  const espacoId = useConta.getState().espacoAbertoId;
  switch (acao) {
    case "escrever":
      useLoja.setState({ paginaBotAbertaId: null, itemVisorAbertoId: null, modalConfiguracoes: null });
      loja.preencherCampo(pedido);
      return;
    case "atalhos":
      useLoja.setState({ modalAtalhos: true });
      return;
    case "modelos":
      useLoja.setState({ modalModelos: true });
      return;
    case "conectores":
      useLoja.setState({ modalConectores: true });
      return;
    case "novo-bot":
      useLoja.setState({ modalCriarBot: true });
      return;
    case "grupo":
      loja.editarGrupo(null);
      return;
    case "biblioteca":
      loja.abrirVisorItem(ID_TELA_BIBLIOTECA);
      return;
    case "paravoce":
      if (espacoId) irPara({ tela: "espaco", espacoId, conversaId: null, dentro: "paravoce" });
  }
}

export async function perguntarAoTimo(duvida: string) {
  const timo = useLoja.getState().bots.find((b) => b.principal);
  if (!timo) return;
  await fecharAjuda();
  useLoja.setState({ paginaBotAbertaId: null, itemVisorAbertoId: null, modalConfiguracoes: null });
  await useLoja.getState().selecionarConversa(timo.id);
  useLoja.getState().preencherCampo(`Tenho uma dúvida sobre o Timobot: ${duvida}`);
}
