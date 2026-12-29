import { Recados } from "../recados.ts";
import type { EstadoMotor } from "../../../compartilhado/tipos.ts";
import type { EventoMotor, Motor, PedidoRodada } from "../tipos.ts";
import { rodarLacoApi } from "./laco.ts";
import { modeloPadraoDoProvedor, testarChave } from "./modelos.ts";
import type { OpcoesInternasApi } from "./tipos.ts";

export { testarChave };

export class MotorApi implements Motor {
  private readonly recados = new Recados();
  readonly orientar = this.recados.orientar;
  readonly id = "api" as const;
  readonly semSessao = true;

  constructor(private readonly opcoes?: OpcoesInternasApi) {}

  async detectar(): Promise<EstadoMotor> {
    return {
      id: "api",
      nome: "Chave de API",
      instalado: true,
      conectado: false,
      versao: "1.0",
      fonte: null,
      ajuda: "Adicione uma chave de API nos ajustes do espaço para usar este motor.",
      modelos: [],
      esforcos: ["low", "medium", "high"],
      limites: [],
    };
  }

  async *rodar(p: PedidoRodada): AsyncIterable<EventoMotor> {
    if (p.sinal.aborted) return;

    if (p.credencial?.tipo !== "chave") {
      yield {
        tipo: "erro",
        texto: "Nenhuma chave de API foi informada para esta rodada. Configure uma chave nos ajustes do espaço.",
        codigo: "login",
      };
      return;
    }

    const { provedor, chave, endereco } = p.credencial;

    if (provedor !== "compativel" && !chave.trim()) {
      yield {
        tipo: "erro",
        texto: "A chave de API está vazia. Confira a chave nos ajustes do espaço e tente de novo.",
        codigo: "login",
      };
      return;
    }

    if (provedor === "compativel" && !endereco?.trim()) {
      yield {
        tipo: "erro",
        texto: "Informe o endereço da API compatível nos ajustes da chave.",
        codigo: "outro",
      };
      return;
    }

    const modelo = p.modelo?.trim() || modeloPadraoDoProvedor(provedor);

    yield* rodarLacoApi(p, { provedor, chave, endereco }, modelo, this.opcoes, this.recados);
  }
}
