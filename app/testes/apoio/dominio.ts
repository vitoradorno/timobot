// DNS e servidor da frente de mentira para os testes do domínio próprio: nada sai para a internet.
import type { IpsDaMaquina, ProvaDoHttps, Rede } from "../../servidor/central/dominio-rede.ts";
import { registrosDe, zonaPeloNome } from "../../servidor/central/dominio-rede.ts";
import type { ErroDaWeb, ServidorWeb } from "../../servidor/central/dominio-web.ts";

export const IP = "203.0.113.10";

export interface MundoDeMentira {
  ips: IpsDaMaquina;
  dns: { a: string[]; aaaa: string[] };
  /** resposta da prova por dentro (127.0.0.1) e por fora */
  porDentro: ProvaDoHttps;
  porFora: ProvaDoHttps;
  temDocker: boolean;
  falhaAoLigar: ErroDaWeb | null;
  registro: string;
  ligado: string | null;
  chamadas: string[];
}

export function mundo(mudancas: Partial<MundoDeMentira> = {}): MundoDeMentira {
  return {
    ips: { v4: IP, v6: null },
    dns: { a: [], aaaa: [] },
    porDentro: "ok",
    porFora: "ok",
    temDocker: true,
    falhaAoLigar: null,
    registro: "",
    ligado: null,
    chamadas: [],
    ...mudancas,
  };
}

export const redeDe = (m: MundoDeMentira): Rede => ({
  ipsDaMaquina: async () => m.ips,
  resolver: async () => m.dns,
  zona: async (nome) => zonaPeloNome(nome),
  provarHttps: async (_dominio, _porta, conectarEm) => (conectarEm ? m.porDentro : m.porFora),
});

export const webDe = (m: MundoDeMentira): ServidorWeb => ({
  disponivel: async () => m.temDocker,
  async ligarHttps(dominio) {
    m.chamadas.push(`https ${dominio}`);
    if (m.falhaAoLigar) throw m.falhaAoLigar;
    m.ligado = dominio;
  },
  async ligarTunel(codigo) {
    m.chamadas.push(`tunel ${codigo.slice(0, 6)}`);
    if (m.falhaAoLigar) throw m.falhaAoLigar;
    m.ligado = "tunel";
  },
  ligado: async () => m.ligado !== null,
  registro: async () => m.registro,
  async desligar() {
    m.chamadas.push("desligar");
    m.ligado = null;
  },
});

export { registrosDe };
