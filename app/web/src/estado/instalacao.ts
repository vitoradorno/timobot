import type { EstadoDasCopias, EstadoDaVersao, EstadoDoEndereco, LinhaDaConferencia, PedidoDeEndereco } from "@comum/instalacao";
import { comCorpo, pedirCentral } from "./api";

/** Endereço próprio, cópias de segurança, versão nova e conferência. Contrato em `compartilhado/instalacao.ts`. */
export const instalacao = {
  endereco: () => pedirCentral<EstadoDoEndereco>("/instalacao/endereco"),
  pedirEndereco: (pedido: PedidoDeEndereco) => pedirCentral<EstadoDoEndereco>("/instalacao/endereco", comCorpo("PUT", pedido)),
  conferirEndereco: () => pedirCentral<EstadoDoEndereco>("/instalacao/endereco/conferir", { method: "POST" }),
  desistirDoEndereco: () => pedirCentral<EstadoDoEndereco>("/instalacao/endereco/desistir", { method: "POST" }),
  desligarEndereco: () => pedirCentral<EstadoDoEndereco>("/instalacao/endereco", { method: "DELETE" }),
  copias: () => pedirCentral<EstadoDasCopias>("/instalacao/copias"),
  fazerCopia: () => pedirCentral<EstadoDasCopias>("/instalacao/copias", { method: "POST" }),
  versao: () => pedirCentral<EstadoDaVersao>("/instalacao/versao"),
  procurarVersao: () => pedirCentral<EstadoDaVersao>("/instalacao/versao/procurar", { method: "POST" }),
  ajustarVersao: (mudanca: { procurar?: boolean; chave?: string | null }) => pedirCentral<EstadoDaVersao>("/instalacao/versao", comCorpo("PATCH", mudanca)),
  atualizar: (mesmoOcupado = false) => pedirCentral<EstadoDaVersao>("/instalacao/versao/atualizar", comCorpo("POST", { mesmoOcupado })),
  conferir: () => pedirCentral<LinhaDaConferencia[]>("/instalacao/conferir"),
};
