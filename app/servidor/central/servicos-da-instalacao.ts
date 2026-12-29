// Liga à central o que é da instalação inteira: as cópias de segurança e o domínio próprio.
import type { DatabaseSync } from "node:sqlite";
import type { Central } from "./central.ts";
import { AgendaDeCopias } from "./copias.ts";
import { redeDeVerdade } from "./dominio-rede.ts";
import { webDeVerdade } from "./dominio-web.ts";
import { Dominio, type OpcoesDoDominio } from "./dominio.ts";

export function servicosDaInstalacao(
  central: Central,
  db: DatabaseSync,
  obterPorta: () => number,
  sobrepor?: Partial<OpcoesDoDominio>,
): { dominio: Dominio; copias: AgendaDeCopias } {
  const { config } = central;
  // O endereço muda com o servidor no ar: links, cookies e a portaria acompanham, inclusive nos espaços já abertos.
  const publicar = (endereco: string | null): void => {
    central.portaria.publicar(endereco);
    config.endereco = endereco;
    for (const { id } of central.espacos.listar()) {
      const ligado = central.ligados.agora(id);
      if (ligado) ligado.config.endereco = endereco;
    }
  };
  return {
    copias: new AgendaDeCopias(config.pastaDados, config.versao, () => central.configurado),
    dominio: new Dominio({
      db,
      arquivoDaChave: config.caminhoChaveCofre,
      fixo: config.endereco,
      portaDoApp: obterPorta,
      temConta: () => central.configurado,
      publicar,
      web: webDeVerdade({ pastaDados: config.pastaDados, codigo: central.codigoDaInstalacao, portaDoApp: obterPorta, docker: config.docker }),
      rede: redeDeVerdade,
      ...sobrepor,
    }),
  };
}
