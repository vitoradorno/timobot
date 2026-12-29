import { registrarAvisos } from "./avisos.ts";
import { Hono } from "hono";
import { ErroAprovacao } from "../cerebro/aprovacoes.ts";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import { registrarAplicativos } from "./aplicativos.ts";
import { registrarArquivos, registrarBiblioteca } from "./biblioteca.ts";
import { registrarBots } from "./bots.ts";
import { registrarBusca } from "./busca.ts";
import type { GerenteDeCanais } from "../canais/gerente.ts";
import { registrarCanais } from "./canais.ts";
import { registrarContasEmail } from "./contas-email.ts";
import { registrarCofre } from "./cofre.ts";
import { registrarComputador } from "./computador.ts";
import type { DependenciasRotas } from "./comum.ts";
import { registrarConhecimento } from "./conhecimento.ts";
import { registrarSkills } from "./skills.ts";
import { registrarConversas } from "./conversas.ts";
import { registrarDocumentos } from "./documentos.ts";
import { registrarParaVoce } from "./paravoce.ts";
import { registrarEstado } from "./estado.ts";
import { registrarGatilhos } from "./gatilhos.ts";
import { registrarGrupos } from "./grupos.ts";
import { hostAutorizado, origemAutorizada } from "./guarda.ts";
import { registrarMcp } from "./mcp.ts";
import { registrarModelos } from "./modelos.ts";
import { registrarMotores } from "./motores.ts";
import { registrarPermissoes } from "./permissoes.ts";
import { registrarRotinas } from "./rotinas.ts";
import { registrarUso } from "./uso.ts";

export function criarAppHono(deps: DependenciasRotas & { gerenteCanais?: GerenteDeCanais }): Hono<AmbienteDoEspaco> {
  const app = new Hono<AmbienteDoEspaco>();

  // Regra dura de segurança: recusa Host estrangeiro em tudo, Origin estrangeiro fora de GET
  // e qualquer leitura da API que não tenha partido do próprio aplicativo.
  app.use("*", async (c, next) => {
    const porta = deps.obterPorta();
    const host = c.req.header("host");
    if (!hostAutorizado(host, porta)) {
      return c.json({ erro: "Host não autorizado." }, 403);
    }

    const metodo = c.req.method.toUpperCase();
    if (metodo !== "GET" && metodo !== "HEAD" && metodo !== "OPTIONS") {
      const origin = c.req.header("origin");
      if (!origemAutorizada(origin, porta)) {
        return c.json({ erro: "Origem não autorizada." }, 403);
      }
    }
    const veioDe = c.req.header("sec-fetch-site");
    if (c.req.path.startsWith("/api/") && veioDe && veioDe !== "same-origin" && veioDe !== "none") {
      return c.json({ erro: "Origem não autorizada." }, 403);
    }

    await next();
  });

  app.onError((erro, c) => {
    if (erro instanceof ErroAprovacao) {
      return c.json({ erro: erro.message, ...(erro.cartao ? { mensagem: erro.cartao } : {}) }, erro.status);
    }
    const msg = erro instanceof Error ? erro.message : "Erro interno do servidor.";
    return c.json({ erro: msg }, 500);
  });

  registrarMcp(app, deps);
  registrarArquivos(app, deps);
  registrarGatilhos(app, deps);

  const api = new Hono<AmbienteDoEspaco>();
  registrarAvisos(api, deps);
  registrarEstado(api, deps);
  registrarParaVoce(api, deps);
  registrarConversas(api, deps);
  registrarBots(api, deps);
  registrarConhecimento(api, deps);
  registrarSkills(api, deps);
  registrarRotinas(api, deps);
  registrarContasEmail(api, deps);
  if (deps.gerenteCanais) registrarCanais(api, { gerenteCanais: deps.gerenteCanais });
  registrarGrupos(api, deps);
  registrarBiblioteca(api, deps);
  registrarDocumentos(api, deps);
  registrarMotores(api, deps);
  registrarComputador(api, deps);
  registrarAplicativos(api, deps);
  registrarPermissoes(api, deps);
  registrarCofre(api, deps);
  registrarUso(api, deps);
  registrarModelos(api, deps);
  registrarBusca(api, deps);
  app.route("/api", api);

  return app;
}
