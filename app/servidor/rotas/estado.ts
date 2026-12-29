import type { Hono } from "hono";
import type { EstadoInicial } from "../../compartilhado/tipos.ts";
import { paraVoceDe } from "../paravoce.ts";
import { pessoaDe, type AmbienteDoEspaco } from "./ambiente.ts";
import type { DependenciasRotas } from "./comum.ts";

export function registrarEstado(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.get("/estado", (c) => {
    const estado: EstadoInicial = {
      versao: deps.config.versao,
      // Provisório até a central entrar: um espaço pessoal só, sem conta.
      espaco: {
        id: "e_pessoal",
        nome: "Pessoal",
        tipo: "pessoal",
        cor: "preto",
        papel: "dono",
        pessoas: 1,
        naoLidas: 0,
        esperando: 0,
        criadoEm: new Date(0).toISOString(),
      },
      pessoas: [],
      paraVoce: paraVoceDe(deps.barramento)?.repo.resumo(pessoaDe(c)?.conta.id ?? "") ?? { pedidos: 0, avisos: 0 },
      bots: deps.repoBots.listar(),
      conversas: deps.repoBots.conversas.listar(),
      grupos: deps.repoBots.listarGrupos(),
      secoes: deps.repoBots.listarSecoes(),
      preferencias: deps.repoBots.obterPreferencias(),
      motores: deps.motores.estadosAtuais(),
    };
    return c.json(estado);
  });
}
