import type { Bot, Grupo } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";

export const MODOS: Array<{ id: Grupo["modo"]; nome: string; explica: string }> = [
  { id: "todos", nome: "Todos respondem", explica: "Um depois do outro, na ordem escolhida." },
  { id: "lider", nome: "Um decide", explica: "Ele responde e chama quem precisar." },
  { id: "mencao", nome: "Só quem você chamar", explica: "Responde quem levar um @." },
];

/**
 * Prévia de cada jeito, com os bots escolhidos: a sua pergunta, e quem fala em que ordem.
 * Só desenho; o nome e a frase ao lado dizem o mesmo para quem não vê.
 */
export function CenaDoModo({ modo, bots }: { modo: Grupo["modo"]; bots: Bot[] }) {
  const trio = bots.slice(0, 3);
  return (
    <span className={`tb-cena tb-cena--${modo}`} aria-hidden="true">
      <span className="tb-cena__pergunta">{modo === "mencao" ? "@" : ""}</span>
      <span className="tb-cena__bots">
        {trio.map((b, i) => (
          <span key={b.id} className="tb-cena__bot" data-lugar={i}>
            <span className="tb-cena__fala">
              <i />
              <i />
              <i />
            </span>
            <AvatarBot forma={b.forma} cor={b.cor} tamanho={24} humor="descanso" reage={false} />
          </span>
        ))}
      </span>
    </span>
  );
}
