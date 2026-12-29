// A linha de DNS, campo por campo, e onde clicar nos três provedores mais comuns.
import { useState } from "react";
import type { EstadoDoEndereco } from "@comum/instalacao";
import { Segmentado } from "@/componentes/Segmentado";
import { Comando } from "./pecas";

type Provedor = "cloudflare" | "registrobr" | "hostinger";

const ONDE: Record<Provedor, (zona: string) => string[]> = {
  cloudflare: (zona) => [
    `Entre em dash.cloudflare.com e clique em ${zona}.`,
    "No menu, abra DNS e clique em Add record.",
    "Preencha os três campos e deixe a nuvem cinza (DNS only), não laranja.",
    "Clique em Save.",
  ],
  registrobr: (zona) => [
    `Entre em registro.br e clique no domínio ${zona}.`,
    "Em DNS, clique em Editar zona. Se pedir o modo avançado, ligue e espere o aviso de liberado.",
    "Clique em Nova entrada e preencha os três campos.",
    "Salve. No Registro.br pode levar até meia hora para valer.",
  ],
  hostinger: (zona) => [
    `Entre no hPanel da Hostinger e abra Domínios, depois ${zona}.`,
    "Abra DNS / Nameservers.",
    "Em Gerenciar registros DNS, preencha os três campos. TTL pode ficar como está.",
    "Clique em Adicionar registro.",
  ],
};

export function PassosDoDns({ estado }: { estado: EstadoDoEndereco }) {
  const [provedor, setProvedor] = useState<Provedor>("cloudflare");
  const zona = estado.zona ?? estado.dominio ?? "";

  if (!estado.registros.length) {
    return (
      <div className="tb-end__dns" aria-busy="true" aria-label="Carregando">
        <i className="tb-eq-osso" style={{ width: "62%" }} aria-hidden="true" />
        <i className="tb-eq-osso" style={{ width: "48%" }} aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="tb-end__dns">
      <p className="tb-end__nota">
        No lugar onde o DNS de <strong>{zona}</strong> é cuidado, crie {estado.registros.length === 1 ? "esta linha" : "estas linhas"}:
      </p>
      {estado.registros.map((r) => (
        <div key={r.tipo} className="tb-end__registro" role="group" aria-label={`Linha ${r.tipo}`}>
          {(
            [
              ["Tipo", r.tipo],
              ["Nome", r.nome],
              ["Valor", r.valor],
            ] as const
          ).map(([campo, valor]) => (
            // Um IPv6 não cabe numa coluna: ganha a linha toda.
            <div key={campo} className={`tb-end__celula ${valor.length > 24 ? "tb-end__celula--inteira" : ""}`}>
              <span>{campo}</span>
              <Comando texto={valor} />
            </div>
          ))}
        </div>
      ))}

      <details className="tb-end__onde">
        <summary>Onde clicar</summary>
        <Segmentado
          variante="caixa"
          valor={provedor}
          aoMudar={setProvedor}
          opcoes={[
            { valor: "cloudflare", rotulo: "Cloudflare" },
            { valor: "registrobr", rotulo: "Registro.br" },
            { valor: "hostinger", rotulo: "Hostinger" },
          ]}
        />
        <ol className="tb-end__passos">
          {ONDE[provedor](zona).map((passo) => (
            <li key={passo}>{passo}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}
