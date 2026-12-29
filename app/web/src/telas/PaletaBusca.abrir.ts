import { useLoja } from "@/estado/loja";

/** Leva à mensagem achada. O endereço ganha `?m=` sozinho, por quem acompanha a loja. */
export function abrirNaMensagem(conversaId: string, mensagemId: string) {
  useLoja.setState({ modalBusca: false, modalConfiguracoes: null, menuMovelAberto: false });
  void useLoja.getState().abrirMensagem(conversaId, mensagemId);
}
