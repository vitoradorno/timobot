import { useState } from "react";
import type { SkillAberta } from "@comum/skills";
import { comCorpo, pedirNoEspacoAtual as pedir } from "@/estado/api";
import { Botao } from "@/componentes/Botao";
import { Modal } from "@/componentes/Modal";
import { Aberta } from "./Aberta";
import { Nova } from "./Nova";
import { Revisar, type Previa } from "./Revisar";

/** Roda um pedido por vez, mostra o erro na própria janela e, se `sair`, fecha quando dá certo. */
export type Fazer = (fn: () => Promise<unknown>, sair?: boolean) => Promise<void>;

export function Janela({ inicial, fechar, exemplo }: { inicial: SkillAberta | "nova"; fechar: () => void; exemplo: boolean }) {
  const [skill, guardar] = useState(inicial === "nova" ? null : inicial);
  const [editando, editar] = useState(false);
  const [previa, conferir] = useState<Previa>();
  const [apagando, apagar] = useState(false);
  const [ocupado, ocupar] = useState(false);
  const [erro, avisar] = useState("");

  const fazer: Fazer = async (fn, sair = false) => {
    if (ocupado) return;
    ocupar(true);
    avisar("");
    try {
      await fn();
      if (sair) fechar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      ocupar(false);
    }
  };

  const [titulo, descricao] = previa
    ? ["Conferir antes de guardar", "Uma skill de fora serve de referência. Ela não dá novas permissões ao bot."]
    : apagando
      ? ["Apagar esta skill?", `Todos os bots deste espaço perdem “${skill?.nome}”, com o histórico dela.`]
      : skill
        ? [skill.nome, editando ? undefined : skill.descricao]
        : ["Nova skill", "Um passo a passo que o bot segue quando precisar."];

  return (
    <Modal aberto largura={600} titulo={titulo} className="tb-sk" aoMudarAberto={(aberta) => !aberta && !ocupado && fechar()}>
      <div className="tb-sk__corpo rolavel" aria-busy={ocupado}>
        {descricao && <p className="tb-sk__resumo">{descricao}</p>}
        {previa ? (
          <Revisar
            previa={previa}
            atualizando={!!skill}
            ocupado={ocupado}
            voltar={() => conferir(undefined)}
            confirmar={(d) => void fazer(() => pedir("/skills/importar/confirmar", comCorpo("POST", d)), true)}
          />
        ) : apagando ? (
          <div className="tb-sk__rodape">
            <Botao onClick={() => apagar(false)}>Cancelar</Botao>
            <Botao variante="perigo" disabled={ocupado} onClick={() => void fazer(() => pedir(`/skills/${skill?.id}`, { method: "DELETE" }), true)}>
              Apagar skill
            </Botao>
          </div>
        ) : skill ? (
          <Aberta
            skill={skill}
            exemplo={exemplo}
            ocupado={ocupado}
            editando={editando}
            editar={editar}
            fazer={fazer}
            recarregar={async () => guardar(await pedir<SkillAberta>(`/skills/${skill.id}`))}
            conferir={conferir}
            apagar={() => apagar(true)}
          />
        ) : (
          <Nova ocupado={ocupado} fazer={fazer} conferir={conferir} />
        )}
        {erro && (
          <p role="alert" className="tb-sk__erro">
            {erro}
          </p>
        )}
      </div>
    </Modal>
  );
}
