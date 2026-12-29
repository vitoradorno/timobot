import { useState } from "react";
import { ArrowLeft, Eye, EyeOff, Send, ShieldAlert } from "lucide-react";
import type { Canal } from "@comum/canais";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo } from "@/componentes/Campo";
import { Cartao } from "@/componentes/Cartao";
import { Dica } from "@/componentes/Dica";
import { Selecao } from "@/componentes/Selecao";
import { useCanais } from "@/estado/canais";

export function FluxoTelegram({
  bots,
  botInicial,
  aoVoltar,
  aoConcluir,
}: {
  bots: Bot[];
  botInicial: string;
  aoVoltar: () => void;
  aoConcluir: (canal: Canal) => void;
}) {
  const criarCanal = useCanais((s) => s.criarCanal);
  const [botId, setBotId] = useState(botInicial);
  const [codigo, setCodigo] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const botEscolhido = bots.find((b) => b.id === botId) ?? bots[0];

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const canal = await criarCanal({ tipo: "telegram", botId, codigo: codigo.trim() });
      aoConcluir(canal);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não consegui ligar o Telegram. Confira o código e tente de novo.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="tb-canais">
      <div className="tb-canais__voltar">
        <Botao variante="fantasma" tamanho="sm" icone={<ArrowLeft size={14} />} onClick={aoVoltar}>
          Voltar
        </Botao>
      </div>
      <Cartao espacado>
        <div className="tb-canais__fluxo-cabeca">
          <span className="tb-canal-escolha__ic tb-canal-escolha__ic--tg" aria-hidden="true">
            <Send size={18} />
          </span>
          <div>
            <h3>Ligar Telegram</h3>
            <p>Crie um bot próprio no Telegram e cole o código aqui. Ele fica cifrado nesta máquina.</p>
          </div>
        </div>

        <ol className="tb-canais__passos">
          <li>
            Abra o <strong>@BotFather</strong> no Telegram e envie <code className="tb-canais__mono">/newbot</code>.
          </li>
          <li>
            Escolha um nome e um endereço terminado em <code className="tb-canais__mono">bot</code>.
          </li>
          <li>Copie o código que o BotFather devolver e cole abaixo.</li>
        </ol>

        <form className="tb-canais__form" onSubmit={(e) => void enviar(e)}>
          <div className="tb-canais__campo">
            <label htmlFor="tb-tg-bot">Bot que vai responder</label>
            <div className="tb-canais__bot-select">
              {botEscolhido && (
                <AvatarBot
                  forma={botEscolhido.forma}
                  cor={botEscolhido.cor}
                  tamanho={28}
                  humor="atento"
                  fundoRecorte="var(--fundo-elevado)"
                />
              )}
              <Selecao
                rotulo="Bot que vai responder"
                valor={botId}
                aoMudar={setBotId}
                opcoes={bots.map((b) => ({ valor: b.id, rotulo: b.nome }))}
              />
            </div>
          </div>

          <div className="tb-canais__campo">
            <label htmlFor="tb-tg-codigo">Código do BotFather</label>
            <div className="tb-canais__senha-wrap">
              <Campo
                id="tb-tg-codigo"
                type={mostrar ? "text" : "password"}
                autoComplete="off"
                spellCheck={false}
                placeholder="123456789:AAH..."
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
              />
              <Dica texto={mostrar ? "Esconder código" : "Mostrar código"}>
                <BotaoIcone
                  rotulo={mostrar ? "Esconder código" : "Mostrar código"}
                  tamanho={32}
                  onClick={() => setMostrar((v) => !v)}
                >
                  {mostrar ? <EyeOff size={15} /> : <Eye size={15} />}
                </BotaoIcone>
              </Dica>
            </div>
            <p className="tb-canais__erro-campo" role="alert">
              {erro ?? ""}
            </p>
          </div>

          <p className="tb-canais__nota-seguranca">
            Quem você liberar depois conversa com o bot como alguém do time e acessa o que ele sabe. Não use para atender
            clientes desconhecidos.
          </p>

          <div className="tb-canais__acoes">
            <Botao variante="fantasma" onClick={aoVoltar}>
              Cancelar
            </Botao>
            <Botao type="submit" variante="primario" disabled={enviando || !botId || !codigo.trim()}>
              {enviando ? "Conferindo..." : "Ligar Telegram"}
            </Botao>
          </div>
        </form>
      </Cartao>
    </div>
  );
}

export function ConfirmacaoTelegram({
  canal,
  bot,
  aoVerCanal,
}: {
  canal: Canal;
  bot: Bot | null;
  aoVerCanal: () => void;
}) {
  return (
    <Cartao espacado className="tb-canais__confirmacao">
      <AvatarBot
        forma={bot?.forma ?? "bolinha"}
        cor={bot?.cor ?? "azul"}
        tamanho={60}
        humor="feliz"
        fundoRecorte="var(--fundo-elevado)"
      />
      <h3>Telegram ligado</h3>
      <p>
        <strong>{bot?.nome ?? canal.nome}</strong> já está ouvindo em{" "}
        <span className="tb-canais__mono">{canal.endereco ?? canal.nome}</span>. Mande um oi pelo Telegram para receber
        seu código de 6 letras e liberar o acesso aqui.
      </p>
      <Botao variante="primario" onClick={aoVerCanal}>
        Ver canal
      </Botao>
    </Cartao>
  );
}

export function FluxoWhatsAppAviso({
  bots,
  botInicial,
  aoVoltar,
  aoConcluir,
}: {
  bots: Bot[];
  botInicial: string;
  aoVoltar: () => void;
  aoConcluir: () => void;
}) {
  const criarCanal = useCanais((s) => s.criarCanal);
  const [botId, setBotId] = useState(botInicial);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const botEscolhido = bots.find((b) => b.id === botId) ?? bots[0];

  const iniciar = async () => {
    setErro(null);
    setEnviando(true);
    try {
      await criarCanal({ tipo: "whatsapp", botId });
      aoConcluir();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não consegui preparar o WhatsApp. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="tb-canais">
      <div className="tb-canais__voltar">
        <Botao variante="fantasma" tamanho="sm" icone={<ArrowLeft size={14} />} onClick={aoVoltar}>
          Voltar
        </Botao>
      </div>
      <Cartao espacado>
        <div className="tb-canais__fluxo-cabeca">
          <span className="tb-canal-escolha__ic tb-canal-escolha__ic--wa" aria-hidden="true">
            <ShieldAlert size={18} />
          </span>
          <div>
            <h3>Antes de ligar o WhatsApp</h3>
            <p>Esta conexão funciona como um aparelho conectado, não pela API oficial da Meta.</p>
          </div>
        </div>

        <ul className="tb-canais__lista-avisos">
          <li>Use um número dedicado. A conexão pode cair e a Meta pode bloquear números com abuso.</li>
          <li>Nada de disparo em massa nem lista de transmissão. O bot só responde a quem escrever antes.</li>
          <li>
            Quem você liberar conversa como alguém do time e o bot usa tudo que sabe. Não serve para atender cliente
            desconhecido.
          </li>
        </ul>

        <div className="tb-canais__campo">
          <label htmlFor="tb-wa-bot">Bot que vai responder</label>
          <div className="tb-canais__bot-select">
            {botEscolhido && (
              <AvatarBot
                forma={botEscolhido.forma}
                cor={botEscolhido.cor}
                tamanho={28}
                humor="atento"
                fundoRecorte="var(--fundo-elevado)"
              />
            )}
            <Selecao
              rotulo="Bot que vai responder"
              valor={botId}
              aoMudar={setBotId}
              opcoes={bots.map((b) => ({ valor: b.id, rotulo: b.nome }))}
            />
          </div>
        </div>

        <p className="tb-canais__erro-campo" role="alert">
          {erro ?? ""}
        </p>

        <div className="tb-canais__acoes">
          <Botao variante="fantasma" onClick={aoVoltar}>
            Cancelar
          </Botao>
          <Botao variante="primario" disabled={enviando || !botId} onClick={() => void iniciar()}>
            {enviando ? "Gerando código..." : "Entendi, gerar código QR"}
          </Botao>
        </div>
      </Cartao>
    </div>
  );
}
