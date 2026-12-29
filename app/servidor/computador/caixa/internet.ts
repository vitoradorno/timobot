import dns from "node:dns/promises";
import http from "node:http";
import net from "node:net";
import type { Duplex } from "node:stream";
import { CABECALHO_DO_FILTRO, ehIpPrivadoOuReservado, MENSAGEM_BLOQUEIO } from "../filtro.ts";
import { ehEnderecoInterno } from "../../cerebro/aprovacoes.ts";
import type { OpcoesInternetCaixa, OrigemDaRede } from "./tipos.ts";

const CORTADA = "A internet está desligada para proteger seus dados. Autorize o acesso para continuar.";
const NAO_LIBERADO = "Este destino não foi liberado para este comando.";
const FALHA = "O site não respondeu. Confira o endereço e tente de novo.";

type ResolvedorDestino = (host: string) => Promise<string | null>;

async function destino(host: string): Promise<string | null> {
  if (ehEnderecoInterno(`http://${host}/`) || host.includes(":") || !host) return null;
  const ips = await dns.lookup(host, { all: true, family: 4 });
  if (!ips.length || ips.some(({ address }) => ehIpPrivadoOuReservado(address))) return null;
  return ips[0].address;
}

class Saida {
  ligada = true;
  recusa: string | null = null;
  conexoes = 0;
  private permitidos: Set<string> | null = null;
  private abertos = new Set<Duplex>();
  private proxy = http.createServer();

  constructor(private readonly resolver: ResolvedorDestino = destino) {
    this.proxy.on("clientError", (_, f) => f.destroy());
    this.proxy.on("request", (req, res) => {
      req.on("error", () => {});
      res.on("error", () => {});
      const recusar = (mensagem: string) => {
        if (res.destroyed || res.headersSent) return res.destroy();
        this.recusa = mensagem;
        res.writeHead(mensagem === FALHA ? 502 : 403, {
          "content-type": "text/plain; charset=utf-8", [CABECALHO_DO_FILTRO]: "1", connection: "close",
        });
        res.end(mensagem);
      };
      const url = URL.parse(req.url ?? "");
      if (!url || url.protocol !== "http:") return recusar(MENSAGEM_BLOQUEIO);
      if (!this.hostPermitido(url.hostname)) return recusar(NAO_LIBERADO);
      void this.resolver(url.hostname).then((ip) => {
        if (req.socket.destroyed || !this.ligada) return;
        if (!this.hostPermitido(url.hostname)) return recusar(NAO_LIBERADO);
        if (!ip) return recusar(MENSAGEM_BLOQUEIO);
        const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith("proxy-")));
        headers.host = url.host;
        const fora = http.request({
          host: ip, port: Number(url.port || 80), agent: false, headers, method: req.method,
          path: url.pathname + url.search, timeout: 15000,
        }, (mensagem) => {
          mensagem.on("error", () => res.destroy());
          res.writeHead(mensagem.statusCode ?? 502, mensagem.headers);
          mensagem.pipe(res);
        });
        fora.on("timeout", () => fora.destroy(new Error(FALHA)));
        fora.on("error", () => recusar(FALHA));
        res.once("close", () => fora.destroy());
        req.pipe(fora);
      }).catch(() => recusar(FALHA));
    });
    this.proxy.on("connect", (req, fluxo, inicio) => {
      const recusar = (mensagem: string) => {
        if (fluxo.destroyed || fluxo.writableEnded) return;
        this.recusa = mensagem;
        fluxo.end(`HTTP/1.1 ${mensagem === FALHA ? "502 Bad Gateway" : "403 Forbidden"}\r\nConnection: close\r\n\r\n${mensagem}`);
      };
      const partes = /^([^:/@\s]+):(\d+)$/.exec(req.url ?? "");
      if (!partes || Number(partes[2]) < 1 || Number(partes[2]) > 65535) return recusar(MENSAGEM_BLOQUEIO);
      if (!this.hostPermitido(partes[1])) return recusar(NAO_LIBERADO);
      void this.resolver(partes[1]).then((ip) => {
        if (fluxo.destroyed || !this.ligada) return;
        if (!this.hostPermitido(partes[1])) return recusar(NAO_LIBERADO);
        if (!ip) return recusar(MENSAGEM_BLOQUEIO);
        const fora = net.connect(Number(partes[2]), ip);
        let conectado = false;
        fora.setTimeout(15000, () => fora.destroy(new Error(FALHA)));
        fora.once("connect", () => {
          conectado = true;
          fora.setTimeout(0);
          fluxo.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          if (inicio.length) fora.write(inicio);
          fluxo.pipe(fora).pipe(fluxo);
        });
        fora.on("error", () => conectado ? fluxo.destroy() : recusar(FALHA));
        fluxo.once("close", () => fora.destroy());
      }).catch(() => recusar(FALHA));
    });
  }

  private hostPermitido(host: string): boolean {
    if (!this.permitidos) return true;
    const limpo = host.trim().toLowerCase().replace(/\.$/, "");
    return this.permitidos.has(limpo);
  }

  aceitar(fluxo: Duplex) {
    if (!this.ligada) {
      this.recusa = CORTADA;
      fluxo.resume();
      fluxo.end(`HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n${CORTADA}`);
      return;
    }
    this.conexoes++;
    this.abertos.add(fluxo);
    fluxo.once("close", () => this.abertos.delete(fluxo));
    this.proxy.emit("connection", fluxo);
  }

  definir(ligada: boolean, opcoes?: OpcoesInternetCaixa) {
    const novos =
      ligada && opcoes?.so && opcoes.so.length > 0
        ? new Set(opcoes.so.map((h) => h.trim().toLowerCase().replace(/\.$/, "")).filter(Boolean))
        : null;
    const mudouRestricao =
      (this.permitidos === null) !== (novos === null) ||
      (this.permitidos !== null &&
        novos !== null &&
        (this.permitidos.size !== novos.size || [...this.permitidos].some((h) => !novos.has(h))));
    this.ligada = ligada;
    this.permitidos = novos;
    if (!ligada || mudouRestricao) {
      if (!ligada && this.abertos.size) this.recusa = CORTADA;
      for (const fluxo of this.abertos) fluxo.destroy();
    }
  }
}

export function internet(resolver?: ResolvedorDestino): Record<OrigemDaRede, Saida> {
  return { terminal: new Saida(resolver), navegador: new Saida(resolver) };
}
