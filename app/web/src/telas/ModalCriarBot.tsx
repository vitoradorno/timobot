import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { CORES, FORMAS, NOME_DA_FORMA, type CorId, type FormaId } from "@/avatar/formas";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo } from "@/componentes/Campo";
import { Modal } from "@/componentes/Modal";
import { useLoja } from "@/estado/loja";
import "./ModalCriarBot.css";

export function ModalCriarBot() {
  const aberto = useLoja((s) => s.modalCriarBot);
  const criarBot = useLoja((s) => s.criarBot);

  const [nome, setNome] = useState("");
  const [forma, setForma] = useState<FormaId>("coracao");
  const [cor, setCor] = useState<CorId>("verde");
  const [formaHover, setFormaHover] = useState<FormaId | null>(null);
  const [criando, setCriando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!aberto) return;
    // Sorteia forma e cor ao abrir
    setNome("");
    setForma(FORMAS[Math.floor(Math.random() * FORMAS.length)]);
    setCor(CORES[Math.floor(Math.random() * CORES.length)].id);
    setCriando(false);
    window.setTimeout(() => inputRef.current?.focus(), 40);
  }, [aberto]);

  const fechar = (v: boolean) => {
    if (criando) return;
    useLoja.setState({ modalCriarBot: v });
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim() || criando) return;
    setCriando(true);
    await criarBot({ nome: nome.trim(), forma, cor });
    setCriando(false);
  };

  const linha1 = FORMAS.slice(0, 7);
  const linha2 = FORMAS.slice(7, 13);

  return (
    <Modal aberto={aberto} aoMudarAberto={fechar} titulo="Criar novo Bot" ocultarCabecalho largura={440} semPadding>
      <form className="tb-criar-bot" onSubmit={(e) => void enviar(e)}>
        <div className="tb-criar-bot__topo">
          <h2 className="tb-criar-bot__titulo">Criar novo Bot</h2>
          <BotaoIcone
            rotulo="Fechar"
            tamanho={30}
            disabled={criando}
            className="tb-criar-bot__fechar"
            onClick={() => fechar(false)}
          >
            <X size={16} />
          </BotaoIcone>
        </div>

        <div className="tb-criar-bot__previa">
          <AvatarBot forma={forma} cor={cor} tamanho={76} humor="atento" />
        </div>

        <div className="tb-criar-bot__campo">
          <label htmlFor="novo-bot-nome" className="tb-criar-bot__label">
            Nome
          </label>
          <Campo
            id="novo-bot-nome"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Dê um nome ao seu Bot"
            spellCheck={false}
            autoComplete="off"
            disabled={criando}
            autoFocus
          />
        </div>

        <div className="tb-criar-bot__campo">
          <span className="tb-criar-bot__label">Avatar</span>
          <div className="tb-criar-bot__caixa-avatar">
            <div className="tb-criar-bot__formas-linha">
              {linha1.map((f) => (
                <button
                  key={f}
                  type="button"
                  disabled={criando}
                  aria-label={NOME_DA_FORMA[f]}
                  aria-pressed={f === forma}
                  className="tb-criar-bot__forma-btn"
                  onMouseEnter={() => setFormaHover(f)}
                  onMouseLeave={() => setFormaHover(null)}
                  onClick={() => setForma(f)}
                >
                  <AvatarBot
                    forma={f}
                    cor={cor}
                    tamanho={35}
                    humor="descanso"
                    reage={false}
                    anel={f === forma ? "forte" : f === formaHover ? "leve" : "nenhum"}
                  />
                </button>
              ))}
            </div>
            <div className="tb-criar-bot__formas-linha tb-criar-bot__formas-linha--deslocada">
              {linha2.map((f) => (
                <button
                  key={f}
                  type="button"
                  disabled={criando}
                  aria-label={NOME_DA_FORMA[f]}
                  aria-pressed={f === forma}
                  className="tb-criar-bot__forma-btn"
                  onMouseEnter={() => setFormaHover(f)}
                  onMouseLeave={() => setFormaHover(null)}
                  onClick={() => setForma(f)}
                >
                  <AvatarBot
                    forma={f}
                    cor={cor}
                    tamanho={35}
                    humor="descanso"
                    reage={false}
                    anel={f === forma ? "forte" : f === formaHover ? "leve" : "nenhum"}
                  />
                </button>
              ))}
            </div>

            <div className="tb-criar-bot__divisor" />

            <div className="tb-criar-bot__cores" role="radiogroup" aria-label="Cor do bot">
              {CORES.map((c) => {
                const selecionada = c.id === cor;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={selecionada}
                    aria-label={c.nome}
                    title={c.nome}
                    disabled={criando}
                    className={["tb-criar-bot__cor-btn", selecionada ? "tb-criar-bot__cor-btn--ativa" : ""].join(" ")}
                    onClick={() => setCor(c.id)}
                  >
                    <span className="tb-criar-bot__cor-bola" style={{ background: c.hex }} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="tb-criar-bot__rodape">
          <Botao variante="secundario" larguraTotal disabled={criando} onClick={() => fechar(false)}>
            Cancelar
          </Botao>
          <Botao type="submit" variante="primario" larguraTotal disabled={!nome.trim() || criando}>
            {criando ? "Criando..." : "Criar"}
          </Botao>
        </div>
      </form>
    </Modal>
  );
}
