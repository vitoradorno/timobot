import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, RefreshCw, Search, Trash2, Users } from "lucide-react";
import type { Canal, ContatoDoCanal } from "@comum/canais";
import type { Bot } from "@comum/tipos";
import type { Humor } from "@/avatar/boneco";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo } from "@/componentes/Campo";
import { Cartao } from "@/componentes/Cartao";
import { Chave } from "@/componentes/Chave";
import { Dica } from "@/componentes/Dica";
import { Selecao } from "@/componentes/Selecao";
import { useCanais } from "@/estado/canais";
import { formatarDataCurta } from "@/estado/util";

const CONTATOS_A_VISTA = 5;

export function CartaoCanal({
  canal,
  bots,
  contatos,
  destaquePrimario,
  aoExcluir,
}: {
  canal: Canal;
  bots: Bot[];
  contatos: ContatoDoCanal[];
  /** Define se este cartão segura a única ação preta principal da tela (primeiro pedido ou primeira falha). */
  destaquePrimario: "pedido" | "erro" | null;
  aoExcluir: () => void;
}) {
  const atualizarCanal = useCanais((s) => s.atualizarCanal);
  const mudarContato = useCanais((s) => s.mudarContato);
  const [busca, setBusca] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [todos, setTodos] = useState(false);

  const bot = bots.find((b) => b.id === canal.botId);
  const pedidos = contatos.filter((c) => c.estado === "pedindo");
  const outros = contatos.filter((c) => c.estado !== "pedindo");
  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q ? outros.filter((c) => c.nome.toLowerCase().includes(q)) : outros;
  }, [outros, busca]);

  // Lista curta por padrão: o botão diz quantos faltam, em vez de cortar uma linha ao meio.
  const visiveis = todos || busca.trim() ? filtrados : filtrados.slice(0, CONTATOS_A_VISTA);
  const escondidos = filtrados.length - visiveis.length;

  const status = rotuloEstado(canal.estado);
  const alternarAtivo = async (ativo: boolean) => {
    setOcupado(true);
    try {
      await atualizarCanal(canal.id, { ativo });
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Cartao dividido className="tb-canal-card">
      <div className="tb-canal-card__cabeca">
        <div className="tb-canal-card__id">
          <AvatarBot
            forma={bot?.forma ?? "bolinha"}
            cor={bot?.cor ?? "preto"}
            tamanho={40}
            humor={humorDoCanal(canal.estado)}
            fundoRecorte="var(--fundo-elevado)"
          />
          <div className="tb-canal-card__meta">
            <div className="tb-canal-card__linha-titulo">
              <strong title={canal.nome}>{canal.nome}</strong>
              <span className={`tb-canal-pill tb-canal-pill--${status.tom}`}>{status.texto}</span>
            </div>
            <div className="tb-canal-card__sub">
              <span>{canal.tipo === "telegram" ? "Telegram" : "WhatsApp"}</span>
              {canal.endereco && <span className="tb-canais__mono">{canal.endereco}</span>}
              {canal.fimSegredo && <span className="tb-canais__mono">{canal.fimSegredo}</span>}
            </div>
          </div>
        </div>
        <div className="tb-canal-card__controles">
          <Chave
            rotulo={canal.ativo === false ? `Ligar ${canal.nome}` : `Pausar ${canal.nome}`}
            ligada={canal.ativo !== false}
            desabilitada={ocupado}
            aoMudar={(v) => void alternarAtivo(v)}
          />
          <Dica texto="Desconectar canal">
            <BotaoIcone rotulo={`Desconectar ${canal.nome}`} tamanho={32} onClick={aoExcluir}>
              <Trash2 size={14} />
            </BotaoIcone>
          </Dica>
        </div>
      </div>

      {canal.estado === "lendo" && <BlocoQrWhatsApp codigoQr={canal.codigoQr} qrExpiraEm={canal.qrExpiraEm ?? null} />}

      {canal.estado === "erro" && (
        <div className="tb-canal-card__alerta" role="alert">
          <div className="tb-canal-card__alerta-corpo">
            <AlertTriangle size={16} />
            <div className="tb-canal-card__alerta-texto">
              <strong>Conexão interrompida</strong>
              <span>{canal.aviso ?? "Não consegui manter a conexão aberta. Tente religar este canal."}</span>
            </div>
          </div>
          <Botao
            variante={destaquePrimario === "erro" ? "primario" : "contorno"}
            tamanho="sm"
            disabled={ocupado}
            icone={<RefreshCw size={13} />}
            onClick={() => void alternarAtivo(true)}
          >
            Ligar de novo
          </Botao>
        </div>
      )}

      <div className="tb-canal-card__bot-linha">
        <span className="tb-canal-card__bot-rotulo">Quem responde</span>
        <Selecao
          rotulo={`Bot que responde em ${canal.nome}`}
          valor={canal.botId}
          aoMudar={(novoBot) => void atualizarCanal(canal.id, { botId: novoBot })}
          opcoes={bots.map((b) => ({ valor: b.id, rotulo: b.nome }))}
        />
      </div>

      <div className="tb-canal-card__contatos">
        {pedidos.length > 0 && (
          <div className="tb-canal-pedidos">
            <div className="tb-canal-secao-topo">
              <span>{pedidos.length === 1 ? "1 pedido esperando liberação" : `${pedidos.length} pedidos esperando liberação`}</span>
            </div>
            <p className="tb-canal-pedidos__aviso">
              Quem você permitir entra na mesma conversa do bot e usa tudo que ele sabe. Só libere pessoas ou grupos de
              confiança, nunca clientes desconhecidos.
            </p>
            <div className="tb-canal-pedidos__lista">
              {pedidos.map((c, idx) => (
                <div key={c.id} className="tb-canal-pedido">
                  <div className="tb-canal-pedido__info">
                    <div className="tb-canal-pedido__nome">
                      {c.tipo === "grupo" && <Users size={13} aria-label="Grupo" />}
                      <strong title={c.nome}>{c.nome}</strong>
                    </div>
                    <span className="tb-canal-pedido__meta">
                      {c.tipo === "grupo" ? "Grupo" : "Conversa direta"} · código vale por 1 hora
                    </span>
                  </div>
                  <div className="tb-canal-pedido__rodape">
                    <div className="tb-canal-pedido__codigo" aria-label={`Código ${c.codigo ?? ""}`}>
                      {c.codigo ?? "------"}
                    </div>
                    <div className="tb-canal-pedido__acoes">
                      <Botao
                        variante={destaquePrimario === "pedido" && idx === 0 ? "primario" : "secundario"}
                        tamanho="sm"
                        icone={<Check size={13} />}
                        onClick={() => void mudarContato(canal.id, c.id, { estado: "permitido" })}
                      >
                        Permitir
                      </Botao>
                      <Botao
                        variante="contorno"
                        tamanho="sm"
                        onClick={() => void mudarContato(canal.id, c.id, { estado: "bloqueado" })}
                      >
                        Bloquear
                      </Botao>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="tb-canal-secao-topo">
          <span>{resumoContatos(outros)}</span>
          {outros.length > 5 && (
            <div className="tb-canal-busca">
              <Campo
                iconeEsquerda={<Search size={13} />}
                placeholder="Filtrar contato"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>
          )}
        </div>

        {outros.length === 0 ? (
          <p className="tb-canal-sem-contatos">
            {pedidos.length > 0
              ? "Nenhum contato liberado ainda. Confira o código acima antes de permitir."
              : "Ninguém mandou mensagem ainda. Quando alguém escrever, o pedido aparece aqui com um código de 6 letras."}
          </p>
        ) : filtrados.length === 0 ? (
          <p className="tb-canal-sem-contatos">Nenhum contato encontrado para "{busca}".</p>
        ) : (
          <div className="tb-canal-contatos-lista">
            {visiveis.map((c) => (
              <div
                key={c.id}
                className={["tb-canal-contato", c.estado === "bloqueado" ? "tb-canal-contato--bloqueado" : ""].join(" ")}
              >
                <div className="tb-canal-contato__texto">
                  <div className="tb-canal-contato__nome">
                    {c.tipo === "grupo" && <Users size={13} aria-label="Grupo" />}
                    <span title={c.nome}>{c.nome}</span>
                    {c.estado === "bloqueado" && <span className="tb-canal-tag-bloq">Bloqueado</span>}
                  </div>
                  <span className="tb-canal-contato__sub">
                    {c.tipo === "grupo" ? "Grupo\u00a0· responde só quando chamado" : "Conversa direta"}
                    {c.ultimaEm ? `\u00a0· última em ${formatarDataCurta(c.ultimaEm)}` : ""}
                  </span>
                  {c.tipo === "pessoa" && c.estado === "permitido" && (
                    <label className="tb-canal-contato__aprova">
                      <Chave
                        pequena
                        ligada={c.podeAprovar}
                        aoMudar={(v) => void mudarContato(canal.id, c.id, { podeAprovar: v })}
                        rotulo={`${c.nome} pode aprovar pedidos`}
                      />
                      <span>Pode aprovar pedidos</span>
                    </label>
                  )}
                </div>
                <div className="tb-canal-contato__acao">
                  {c.estado === "permitido" ? (
                    <Botao
                      variante="fantasma"
                      tamanho="sm"
                      onClick={() => void mudarContato(canal.id, c.id, { estado: "bloqueado" })}
                    >
                      Bloquear
                    </Botao>
                  ) : (
                    <Botao
                      variante="contorno"
                      tamanho="sm"
                      onClick={() => void mudarContato(canal.id, c.id, { estado: "permitido" })}
                    >
                      Permitir
                    </Botao>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {!busca.trim() && filtrados.length > CONTATOS_A_VISTA && (
          <Botao variante="fantasma" tamanho="sm" aria-expanded={todos} onClick={() => setTodos((v) => !v)}>
            {todos ? "Mostrar menos" : escondidos === 1 ? "Mostrar mais 1 contato" : `Mostrar mais ${escondidos} contatos`}
          </Botao>
        )}
      </div>
    </Cartao>
  );
}

function BlocoQrWhatsApp({ codigoQr, qrExpiraEm }: { codigoQr: string | null; qrExpiraEm: string | null }) {
  const [segundos, setSegundos] = useState(() => calcularRestante(qrExpiraEm));

  useEffect(() => {
    setSegundos(calcularRestante(qrExpiraEm));
    if (!qrExpiraEm) return;
    const id = window.setInterval(() => setSegundos(calcularRestante(qrExpiraEm)), 1000);
    return () => window.clearInterval(id);
  }, [qrExpiraEm]);

  const dataUriQr = useMemo(() => {
    if (!codigoQr || !codigoQr.trim().startsWith("<svg")) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(codigoQr)}`;
  }, [codigoQr]);

  return (
    <div className="tb-canal-qr">
      <div className="tb-canal-qr__quadro">
        {dataUriQr ? (
          <img src={dataUriQr} alt="Código QR para conectar o WhatsApp" className="tb-canal-qr__img" />
        ) : (
          <div className="tb-canal-qr__carregando" aria-label="Gerando código QR" />
        )}
      </div>
      <div className="tb-canal-qr__texto">
        <strong>Abra o WhatsApp, Aparelhos conectados</strong>
        <p>Toque em Conectar aparelho e aponte a câmera para o código.</p>
        <span
          className="tb-canal-qr__contagem"
          aria-live="polite"
        >
          {segundos > 0 ? `Renova sozinho em ${segundos} s` : "Gerando outro código…"}
        </span>
      </div>
    </div>
  );
}

function resumoContatos(contatos: ContatoDoCanal[]): string {
  const permitidos = contatos.filter((c) => c.estado === "permitido").length;
  const bloqueados = contatos.filter((c) => c.estado === "bloqueado").length;
  const partes: string[] = [];
  if (permitidos > 0) partes.push(permitidos === 1 ? "1 permitido" : `${permitidos} permitidos`);
  if (bloqueados > 0) partes.push(bloqueados === 1 ? "1 bloqueado" : `${bloqueados} bloqueados`);
  return partes.length > 0 ? `Contatos (${partes.join(", ")})` : "Contatos";
}

function calcularRestante(iso: string | null): number {
  if (!iso) return 0;
  const diff = Math.ceil((Date.parse(iso) - Date.now()) / 1000);
  return Number.isFinite(diff) && diff > 0 ? diff : 0;
}

function humorDoCanal(estado: Canal["estado"]): Humor {
  if (estado === "ligado") return "atento";
  if (estado === "ligando") return "preparando";
  if (estado === "lendo") return "esperando";
  if (estado === "erro") return "triste";
  return "dormindo";
}

function rotuloEstado(estado: Canal["estado"]): { texto: string; tom: "ok" | "aviso" | "erro" | "neutro" } {
  if (estado === "ligado") return { texto: "Ligado", tom: "ok" };
  if (estado === "ligando") return { texto: "Ligando", tom: "neutro" };
  if (estado === "lendo") return { texto: "Esperando ler", tom: "aviso" };
  if (estado === "erro") return { texto: "Caiu", tom: "erro" };
  return { texto: "Desligado", tom: "neutro" };
}
