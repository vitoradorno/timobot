import type http from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import type { EspacoLigado } from "../espaco.ts";
import { ehDoMesmoDono } from "../vizinhanca.ts";
import { criarAppDaCentral } from "./app.ts";
import type { Central, Dentro } from "./central.ts";
import { ErroDaCentral } from "./comum.ts";
import { pareceUmPasse } from "./passe.ts";
import { ehLocal, escreverCookie, lerCookie } from "./portaria.ts";
import { VALIDADE_LEMBRADA_MS } from "./sessoes.ts";

const DO_ESPACO = /^\/e\/(e_[0-9a-f]{12})(\/(api|arquivos|anexos|mcp|gatilhos|ws)(?:\/.*)?)$/;
/** Volta do login de um aplicativo: é outro site que traz a pessoa. Quem confere é o `state` de uso único da rota. */
const VOLTA_DO_APLICATIVO = "/api/conectores/retorno";
const ENTRE = "Entre na sua conta para continuar.";
const LIMITE_DE_MENSAGEM = 8 * 1024 * 1024;

export interface Ligacao {
  req: http.IncomingMessage;
  res: http.ServerResponse;
}

export interface Roteador {
  /** o endereço é do servidor, e não uma tela */
  ehDoServidor(caminho: string): boolean;
  /** Conferências que valem para tudo, inclusive arquivos da interface. Devolve o motivo da recusa. */
  recusar(req: http.IncomingMessage): Promise<string | null>;
  atender(pedido: Request, ligacao: Ligacao): Promise<Response>;
  subir(req: http.IncomingMessage, socket: Duplex, cabeca: Buffer): Promise<void>;
  fechar(): Promise<void>;
}

export function criarRoteador(central: Central, obterPorta: () => number): Roteador {
  const { portaria, conexoes, ligados } = central;
  const app = criarAppDaCentral(central);
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITE_DE_MENSAGEM });

  const recusar = async (req: http.IncomingMessage): Promise<string | null> => {
    if (!portaria.hostAutorizado(req.headers.host)) return "Host não autorizado.";
    // Aberto para outras pessoas, quem barra é o login. Sem isso, só entra o dono da máquina.
    if (!portaria.exposto && !(await ehDoMesmoDono(req.socket))) return "Este Timobot é de outro usuário desta máquina.";
    return null;
  };

  /** Ferramentas do bot: só de um programa desta máquina, do mesmo usuário e sem passar por proxy. */
  const vemDaMaquina = async (req: http.IncomingMessage): Promise<boolean> =>
    ehLocal(req.socket.remoteAddress ?? "") &&
    portaria.hostLocal(req.headers.host) &&
    req.headers["x-forwarded-for"] === undefined &&
    (await ehDoMesmoDono(req.socket));

  /** O espaço recebe o pedido como se estivesse sozinho: caminho sem o começo e já conferido por aqui. */
  const paraOEspaco = (pedido: Request, caminho: string, sinal: AbortSignal = pedido.signal): Request => {
    const url = new URL(pedido.url);
    const cabecalhos = new Headers(pedido.headers);
    cabecalhos.set("host", `127.0.0.1:${obterPorta()}`);
    for (const nome of ["origin", "sec-fetch-site", "cookie"]) cabecalhos.delete(nome);
    const comCorpo = pedido.method !== "GET" && pedido.method !== "HEAD";
    return new Request(`http://127.0.0.1:${obterPorta()}${caminho}${url.search}`, {
      method: pedido.method,
      headers: cabecalhos,
      signal: sinal,
      ...(comCorpo ? { body: pedido.body, duplex: "half" } : {}),
    } as RequestInit);
  };

  const abrir = async (id: string): Promise<EspacoLigado> => {
    if (!central.espacos.buscar(id)) throw new ErroDaCentral(404, "Espaço não encontrado.");
    return ligados.abrir(id);
  };

  const noEspaco = async (
    pedido: Request,
    { req, res }: Ligacao,
    [id, resto, parte]: [id: string, resto: string, parte: string],
  ): Promise<Response> => {
    if (parte === "gatilhos") return (await abrir(id)).app.fetch(paraOEspaco(pedido, resto), {});
    if (parte === "mcp") {
      if (!(await vemDaMaquina(req))) return falha(403, "Este endereço é só para os bots.");
      return (await abrir(id)).app.fetch(paraOEspaco(pedido, resto), {});
    }

    let caminho = resto;
    if (parte === "arquivos") {
      const [, , passe = "", itemId = ""] = resto.split("/");
      if (pareceUmPasse(passe)) {
        caminho = `/arquivos${resto.slice("/arquivos/".length + passe.length)}`;
        const leitura = pedido.method === "GET" || pedido.method === "HEAD";
        if (leitura && central.passes.confere(passe, id, itemId)) return (await abrir(id)).app.fetch(paraOEspaco(pedido, caminho), {});
      }
    }

    const deVolta = resto === VOLTA_DO_APLICATIVO && pedido.method === "GET" && pedido.headers.get("sec-fetch-dest") === "document";
    if (!deVolta && !portaria.leituraAutorizada(pedido.headers.get("sec-fetch-site"))) return falha(403, "Origem não autorizada.");
    const quem = central.quemE(lerCookie(req.headers.cookie));
    if (!quem) return falha(401, ENTRE);
    if (!central.noEspaco(quem, id)) return falha(404, "Espaço não encontrado.");
    const espaco = await abrir(id);
    // Ligar um espaço demora: a pessoa pode ter saído dele nesse meio tempo.
    const pessoa = central.noEspaco(quem, id);
    if (!pessoa) return falha(404, "Espaço não encontrado.");
    if (resto === "/api/estado") central.contas.abriuEspaco(quem.conta.id, id);

    const cortar = new AbortController();
    const largar = conexoes.acompanhar({ contaId: quem.conta.id, sessaoId: quem.id, espacoId: id }, cortar);
    res.once("close", largar);
    const resposta = await espaco.app.fetch(paraOEspaco(pedido, caminho, AbortSignal.any([pedido.signal, cortar.signal])), { pessoa });
    return comCookieNovo(quem, req, resposta);
  };

  /** Quem usa todo dia nunca é desconectado: o cookie de 30 dias é mandado de novo uma vez por dia. */
  const comCookieNovo = (quem: Dentro | null, req: http.IncomingMessage, resposta: Response): Response => {
    const codigo = lerCookie(req.headers.cookie);
    if (!quem?.renovarCookie || !codigo || resposta.headers.has("set-cookie")) return resposta;
    central.sessoes.cookieRenovado(quem.id);
    const nova = new Response(resposta.body, resposta);
    nova.headers.set("Set-Cookie", escreverCookie(codigo, { seguro: portaria.cookieSeguro(req.headers.host), validadeMs: VALIDADE_LEMBRADA_MS }));
    return nova;
  };

  return {
    ehDoServidor: (caminho) => caminho === "/api" || caminho.startsWith("/api/") || DO_ESPACO.test(caminho),
    recusar,

    async atender(pedido, ligacao) {
      const { req } = ligacao;
      try {
        const caminho = new URL(pedido.url).pathname;
        const leitura = ["GET", "HEAD", "OPTIONS"].includes(pedido.method);
        const [, id, resto, parte] = DO_ESPACO.exec(caminho) ?? [];
        // Chamada de fora vem de qualquer lugar: quem confere é o código secreto dela.
        if (parte !== "gatilhos" && !leitura && !portaria.origemAutorizada(pedido.headers.get("origin"))) return falha(403, "Origem não autorizada.");
        if (id) return await noEspaco(pedido, ligacao, [id, resto, parte]);
        if (!portaria.leituraAutorizada(pedido.headers.get("sec-fetch-site"))) return falha(403, "Origem não autorizada.");
        const quem = central.quemE(lerCookie(req.headers.cookie));
        return comCookieNovo(quem, req, await app.fetch(pedido, { quem, endereco: portaria.enderecoDe(req) }));
      } catch (erro) {
        if (erro instanceof ErroDaCentral) return falha(erro.status, erro.message);
        console.error("Erro ao atender:", erro);
        return falha(500, "Algo deu errado aqui dentro. Tente de novo em instantes.");
      }
    },

    async subir(req, socket, cabeca) {
      // Quem fecha antes da resposta não pode derrubar o servidor.
      socket.on("error", () => socket.destroy());
      const negar = (status: string) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      try {
        const [, id, resto] = DO_ESPACO.exec(new URL(req.url ?? "/", "http://local").pathname) ?? [];
        if ((await recusar(req)) || !portaria.origemAutorizada(req.headers.origin)) return void negar("403 Forbidden");
        const cookie = lerCookie(req.headers.cookie);
        const entrando = central.quemE(cookie);
        if (!entrando) return void negar("401 Unauthorized");
        if (!id || !central.noEspaco(entrando, id)) return void negar("404 Not Found");
        const espaco = await abrir(id);
        const quem = central.quemE(cookie);
        const pessoa = quem && central.noEspaco(quem, id);
        const canal = espaco.ws.find((w) => w.caminho.test(resto));
        if (!pessoa || !canal) return void negar("404 Not Found");
        wss.handleUpgrade(req, socket, cabeca, (ws) => {
          ws.on("error", () => ws.terminate());
          conexoes.adicionar(ws, { contaId: pessoa.conta.id, sessaoId: pessoa.sessaoId, espacoId: id }, resto === "/ws");
          canal.atender(ws, (canal.caminho.exec(resto) ?? []).slice(1), pessoa);
        });
      } catch (erro) {
        console.error("Erro ao abrir o tempo real:", erro);
        negar("500 Internal Server Error");
      }
    },

    fechar: () => new Promise((ok) => wss.close(() => ok())),
  };
}

function falha(status: number, erro: string): Response {
  return Response.json({ erro }, { status, headers: { "Cache-Control": "no-store" } });
}
