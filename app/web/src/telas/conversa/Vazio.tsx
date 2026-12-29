/** Conversa sem nada: o bot em pé, uma frase e até três começos que preenchem o campo. */
import type { Bot, Grupo } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { AvatarGrupo } from "@/componentes/AvatarGrupo";
import { useLoja } from "@/estado/loja";
import { sugestoesPara } from "./sugestoes";

export function Vazio({ bot, grupo }: { bot: Bot | null; grupo: Grupo | null }) {
  const nascendo = useLoja((s) => (bot ? !!s.nascendoPorBot[bot.id] : false));
  const nome = bot?.nome ?? grupo?.nome ?? "";
  return (
    <div className="tb-comeco-de-conversa">
      {bot ? (
        <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={112} humor="atento" aoNascer={nascendo} />
      ) : (
        grupo && <AvatarGrupo membros={grupo.membros} tamanho={96} fundoRecorte="var(--fundo)" />
      )}
      <h2>{bot ? `Oi, aqui é ${nome}.` : nome}</h2>
      <p>{bot?.resumo?.trim() || (bot ? "Diga o que precisa, do seu jeito." : "Escreva para o grupo, ou chame um bot com @.")}</p>
      <ul>
        {sugestoesPara(bot, grupo).map((texto) => (
          <li key={texto}>
            <button type="button" onClick={() => useLoja.getState().preencherCampo(texto)}>
              {texto}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
