import { BookOpen } from "lucide-react";
import { Dica } from "@/componentes/Dica";
import { abrirSkills, useNaPaginaSkills } from "@/estado/skills";

export function LinhaSkills({ trilho = false }: { trilho?: boolean }) {
  const ativa = useNaPaginaSkills();
  const linha = <button className="tb-para-linha" type="button" aria-label="Skills" aria-current={ativa ? "page" : undefined} onClick={abrirSkills}>
    <span className="tb-para-linha__rostos"><BookOpen size={20} strokeWidth={1.7} /></span>
    {!trilho && <span className="tb-para-linha__texto">Skills</span>}
  </button>;
  return trilho ? <Dica lado="right" texto="Skills">{linha}</Dica> : linha;
}
