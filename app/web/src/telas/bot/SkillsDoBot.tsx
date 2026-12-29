import { useEffect, useState } from "react";
import type { SkillDoBot } from "@comum/skills";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { Chave } from "@/componentes/Chave";
import { aoEvento, comCorpo, pedirNoEspacoAtual as pedir } from "@/estado/api";
import { abrirSkills } from "@/estado/skills";
import { skillsDeExemplo } from "@/estado/skillsDeExemplo";

export function SkillsDoBot({ id, exemplo }: { id:string; exemplo:boolean }) {
  const [lista, listar] = useState<SkillDoBot[]>();
  const [erro, avisar] = useState("");
  const [vez, atualizar] = useState(0);
  const [ocupado, ocupar] = useState(false);
  useEffect(() => {
    if (exemplo) { listar(skillsDeExemplo(id)); return; }
    let ativa = true;
    void pedir<SkillDoBot[]>("/bots/"+id+"/skills").then(l => {
      if (ativa) listar(l.sort((a,b) => Number(b.ligada)-Number(a.ligada)));
    }).catch(e => { if (ativa) avisar(e.message); });
    const parar = aoEvento(e => { if (e.tipo === "skills" || e.tipo === "ola") atualizar(n => n+1); });
    return () => { ativa=false; parar(); };
  },[id,exemplo,vez]);
  async function mudar(h:SkillDoBot, ligada:boolean) {
    ocupar(true); avisar("");
    try {
      await pedir("/skills/"+h.id+"/bots/"+id,comCorpo("PUT",{ligada}));
      atualizar(n => n+1);
    } catch(e) { avisar((e as Error).message); }
    finally { ocupar(false); }
  }
  return <section className="tb-saber__bloco">
    <div className="tb-saber__linha"><h2>Skills</h2><Botao onClick={abrirSkills}>Ver todas</Botao></div>
    {erro && <div role="alert">{erro} <Botao onClick={() => { avisar(""); atualizar(n => n+1); }}>Tentar de novo</Botao></div>}
    {!lista && !erro && <p role="status">Carregando skills…</p>}
    <Cartao dividido>
      {lista && !lista.length && <p className="tb-saber__vazio">Abra “Ver todas” para adicionar a primeira skill.</p>}
      {lista?.map(h => <LinhaDeAjuste key={h.id} titulo={h.nome} descricao={`/${h.apelido} · ${h.descricao}`}
        controle={<Chave rotulo={h.nome} ligada={h.ligada} desabilitada={exemplo || ocupado} aoMudar={ligada => void mudar(h,ligada)}/>}/>)}
    </Cartao>
  </section>;
}
