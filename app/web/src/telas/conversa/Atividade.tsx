/** O fim da conversa: o que os bots estão fazendo agora, quem está esperando e que colega está digitando. */
import { useMemo } from "react";
import type { Bot, Grupo, Mensagem } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { useConta } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { estadoParaHumor } from "@/estado/util";
import { AvatarPessoa } from "@/telas/equipe/AvatarPessoa";
import { contaNoCartao, fraseDeQuemDigita } from "./itens";

interface Props {
  conversaId: string;
  bot: Bot | null;
  grupo: Grupo | null;
  mensagens: Mensagem[];
  /** quem está respondendo num grupo, na ordem em que começou */
  trabalhando: Bot[];
}

const NINGUEM: never[] = [];

export function Atividade({ conversaId, bot, grupo, mensagens, trabalhando }: Props) {
  const felizAte = useLoja((s) => (bot ? s.felizAtePorBot[bot.id] ?? 0 : 0));
  const nascendo = useLoja((s) => (bot ? !!s.nascendoPorBot[bot.id] : false));
  const eu = useConta((s) => s.inicio?.conta?.id ?? null);
  const digitando = useLoja((s) => s.digitandoPorConversa[conversaId] ?? NINGUEM);
  const colegas = useMemo(() => digitando.filter((d) => d.pessoa.id !== eu).map((d) => d.pessoa), [digitando, eu]);

  const ultima = mensagens.at(-1);
  const ocupado = bot?.estado === "preparando" || bot?.estado === "trabalhando";
  const esperandoResposta = bot?.estado === "esperando" && ultima?.autor === "voce";

  return (
    <>
      {bot && ocupado && !contaNoCartao(mensagens, bot.id) && (
        <div className="tb-atividade-linha" role="status" aria-live="polite">
          <AvatarBot
            forma={bot.forma}
            cor={bot.cor}
            tamanho={26}
            humor={estadoParaHumor(bot.estado, true, felizAte)}
            reage={false}
            aoNascer={nascendo}
          />
          <span className="tb-atividade-linha__texto texto-brilho">{bot.atividade ?? <span className="sr-only">{bot.nome} está escrevendo</span>}</span>
        </div>
      )}
      {/* Pedido de rotina ou de outro bot continua de pé, e a mensagem nova fica na fila: diz por que ele não respondeu ainda. */}
      {bot && esperandoResposta && (
        <div className="tb-atividade-linha" role="status" aria-live="polite">
          <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={26} humor="esperando" reage={false} />
          <span className="tb-atividade-linha__texto">
            {mensagens.some((m) => m.aprovacao?.decisao === "pendente")
              ? `${bot.nome} lê isto assim que você responder ao pedido acima`
              : bot.atividade}
          </span>
        </div>
      )}
      {grupo &&
        trabalhando
          .filter((b) => b.estado !== "esperando" && !contaNoCartao(mensagens, b.id))
          .map((b) => (
            <div key={b.id} className="tb-atividade-linha" role="status" aria-live="polite">
              <AvatarBot forma={b.forma} cor={b.cor} tamanho={26} humor="trabalhando" reage={false} />
              <span className="tb-atividade-linha__texto texto-brilho">{b.atividade || `${b.nome} está pensando`}</span>
            </div>
          ))}
      {colegas.length > 0 && (
        <div className="tb-atividade-linha tb-atividade-linha--pessoas" role="status" aria-live="polite">
          <span className="tb-atividade-linha__pessoas">
            {colegas.slice(0, 3).map((p) => (
              <AvatarPessoa key={p.id} pessoa={p} tamanho={26} />
            ))}
          </span>
          <span className="tb-atividade-linha__texto">{fraseDeQuemDigita(colegas.map((p) => p.nome))}</span>
          <span className="tb-pontinhos" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </div>
      )}
    </>
  );
}
