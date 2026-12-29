import type { SkillAberta } from "@comum/skills";
import { AreaTexto, Campo } from "@/componentes/Campo";

export type Dados = Pick<SkillAberta, "nome" | "apelido" | "descricao" | "conteudo">;
export const completa = (d: Dados) => Boolean(d.nome.trim() && d.descricao.trim() && d.conteudo.trim());

export function Campos({ dados, mudar, comApelido = false }: { dados: Dados; mudar: (d: Dados) => void; comApelido?: boolean }) {
  return (
    <>
      <label className="tb-sk__campo">
        <span>Nome</span>
        <Campo autoFocus maxLength={120} placeholder="Relatório de segunda" value={dados.nome} onChange={(e) => mudar({ ...dados, nome: e.target.value })} />
      </label>
      {comApelido && (
        <label className="tb-sk__campo">
          <span>Como chamar na conversa, depois da barra</span>
          <Campo maxLength={64} value={dados.apelido} onChange={(e) => mudar({ ...dados, apelido: e.target.value })} />
        </label>
      )}
      <label className="tb-sk__campo">
        <span>Quando usar</span>
        <AreaTexto
          rows={2}
          maxLength={1024}
          placeholder="Quando eu pedir os números da semana."
          value={dados.descricao}
          onChange={(e) => mudar({ ...dados, descricao: e.target.value })}
        />
      </label>
      <label className="tb-sk__campo">
        <span>Passo a passo</span>
        <AreaTexto
          rows={8}
          placeholder={"1. Abra a planilha de vendas.\n2. Compare com a semana passada.\n3. Escreva três frases com o que mudou."}
          value={dados.conteudo}
          onChange={(e) => mudar({ ...dados, conteudo: e.target.value })}
        />
      </label>
    </>
  );
}
