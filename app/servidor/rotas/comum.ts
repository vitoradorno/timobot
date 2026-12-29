import type { Barramento } from "../barramento.ts";
import type { Biblioteca } from "../biblioteca.ts";
import type { GerenciadorAprovacoes } from "../cerebro/aprovacoes.ts";
import type { GerenciadorIniciativa } from "../cerebro/iniciativa.ts";
import type { GerenciadorRodadas } from "../cerebro/rodadas.ts";
import type { ConfigServidor } from "../config.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { RepoConhecimento } from "../dados/conhecimento.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import type { RepoRodadas } from "../dados/rodadas.ts";
import type { Cofre } from "../cofre.ts";
import type { ComputadoresDosBots } from "../computador/navegador.ts";
import type { ServidorMcp } from "../mcp.ts";
import type { GerenciadorModelos } from "../modelos.ts";
import type { RegistroMotores } from "../motores/detectar.ts";
import type { AgendadorRotinas } from "../rotinas.ts";
import type { GerenteDeEmail } from "../gatilhos/email.ts";

export interface DependenciasRotas {
  avisos?: import("../avisos/servico.ts").ServicoDeAvisos;
  config: ConfigServidor;
  obterPorta: () => number;
  repoBots: RepoBots;
  repoMensagens: RepoMensagens;
  repoRodadas: RepoRodadas;
  repoConhecimento: RepoConhecimento;
  biblioteca: Biblioteca;
  cofre: Cofre;
  modelos: GerenciadorModelos;
  agendador: AgendadorRotinas;
  gerenteEmail?: GerenteDeEmail;
  aprovacoes: GerenciadorAprovacoes;
  computadores: ComputadoresDosBots;
  rodadas: GerenciadorRodadas;
  iniciativa: GerenciadorIniciativa;
  mcp: ServidorMcp;
  motores: RegistroMotores;
  barramento: Barramento;
}

export async function lerCorpoJson(req: Request): Promise<unknown> {
  const texto = await req.text();
  if (!texto.trim()) return {};
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}
