import { Modal } from "@/componentes/Modal";
import { useLoja } from "@/estado/loja";
import { ListaDeAtalhos } from "@/telas/ajuda/ListaDeAtalhos";

export function ModalAtalhos() {
  const aberto = useLoja((s) => s.modalAtalhos);

  return (
    <Modal aberto={aberto} aoMudarAberto={(v) => useLoja.setState({ modalAtalhos: v })} titulo="Atalhos de teclado" largura={720}>
      <ListaDeAtalhos />
    </Modal>
  );
}
