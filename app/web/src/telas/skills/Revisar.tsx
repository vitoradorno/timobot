import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ShieldAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";

export interface Previa {
  previa: string;
  admin: boolean;
  lista: Array<{
    id: number;
    nome: string;
    descricao: string;
    nivel: string;
    avisos: Array<{ motivo: string; arquivo: string; linha: number }>;
    arquivos: Array<{ nome: string; texto?: string; antes?: string; mudanca: string }>;
  }>;
}

function Marcar({ marcado, aoMudar, desabilitado, children }: { marcado: boolean; aoMudar: (v: boolean) => void; desabilitado?: boolean; children: ReactNode }) {
  return (
    <label className="tb-sk__marcar">
      <input type="checkbox" className="sr-only" checked={marcado} disabled={desabilitado} onChange={(e) => aoMudar(e.target.checked)} />
      <span aria-hidden="true">{marcado && <Check size={13} strokeWidth={3} />}</span>
      {children}
    </label>
  );
}

const NIVEIS: Record<string, { texto: string; Icone: typeof Check }> = {
  normal: { texto: "Nada suspeito encontrado", Icone: ShieldCheck },
  perigosa: { texto: "Perigosa", Icone: ShieldAlert },
};
const ATENCAO = { texto: "Pede atenção", Icone: TriangleAlert };

export function Revisar({ previa, atualizando, ocupado, voltar, confirmar }: {
  previa: Previa;
  atualizando: boolean;
  ocupado: boolean;
  voltar: () => void;
  confirmar: (d: object) => void;
}) {
  const varias = previa.lista.length > 1;
  const [ids, marcar] = useState<number[]>(varias ? [] : [0]);
  const [aceito, aceitar] = useState(false);
  const [risco, assumir] = useState(false);
  const ativas = previa.lista.filter((h) => ids.includes(h.id));
  const perigo = ativas.some((h) => h.nivel === "perigosa");
  const alerta = ativas.some((h) => h.avisos.length);
  const igual = atualizando && ativas.every((h) => h.arquivos.every((a) => a.mudanca === "Igual"));

  return (
    <>
      {previa.lista.map((h) => {
        const { texto, Icone } = NIVEIS[h.nivel] ?? ATENCAO;
        const nome = <strong>{h.nome}</strong>;
        return (
          <Cartao espacado key={h.id} className="tb-sk__revista">
            {varias ? (
              <Marcar
                marcado={ids.includes(h.id)}
                desabilitado={atualizando}
                aoMudar={(sim) => {
                  marcar(sim ? [...ids, h.id] : ids.filter((i) => i !== h.id));
                  aceitar(false);
                  assumir(false);
                }}
              >
                {nome}
              </Marcar>
            ) : (
              nome
            )}
            <p>{h.descricao}</p>
            <div className={`tb-sk__nivel tb-sk__nivel--${h.nivel === "normal" || h.nivel === "perigosa" ? h.nivel : "atencao"}`}>
              <Icone size={16} aria-hidden />
              <span>{texto}</span>
            </div>
            {h.avisos.length > 0 && (
              <ul className="tb-sk__avisos">
                {h.avisos.map((a, i) => (
                  <li key={i}>
                    {a.motivo} <small>{a.linha ? `${a.arquivo}, linha ${a.linha}` : a.arquivo}</small>
                  </li>
                ))}
              </ul>
            )}
            {h.arquivos.map((a) => (
              <details key={a.nome} className="tb-sk__dobra" open={atualizando && a.mudanca !== "Igual"}>
                <summary>
                  <span>{a.nome}</span>
                  {a.mudanca && <small>{a.mudanca}</small>}
                  <ChevronDown size={16} aria-hidden />
                </summary>
                {a.antes && (
                  <>
                    <small>Antes</small>
                    <pre className="rolavel">{a.antes}</pre>
                    <small>Agora</small>
                  </>
                )}
                <pre className="rolavel">{a.texto ?? (a.mudanca === "Removido" ? "Removido" : "Arquivo sem prévia de texto.")}</pre>
              </details>
            ))}
          </Cartao>
        );
      })}
      {igual && <p>Você já tem esta versão.</p>}
      {alerta && (
        <Marcar marcado={aceito} aoMudar={(sim) => (aceitar(sim), assumir(false))}>
          Li os avisos e quero continuar
        </Marcar>
      )}
      {perigo && !previa.admin && <p>Peça a quem administra o espaço para conferir e trazer esta skill.</p>}
      {perigo && previa.admin && aceito && (
        <Marcar marcado={risco} aoMudar={assumir}>
          Confirmo que quero guardar mesmo com o risco
        </Marcar>
      )}
      <div className="tb-sk__rodape">
        <Botao onClick={voltar}>Voltar</Botao>
        <Botao
          variante="primario"
          disabled={ocupado || !ids.length || igual || (alerta && !aceito) || (perigo && !risco)}
          onClick={() => confirmar({ previa: previa.previa, escolhidas: ids, aceitoOsAvisos: aceito, confirmarRisco: risco })}
        >
          {atualizando ? "Atualizar skill" : ids.length > 1 ? `Guardar ${ids.length} skills` : "Guardar skill"}
        </Botao>
      </div>
    </>
  );
}
