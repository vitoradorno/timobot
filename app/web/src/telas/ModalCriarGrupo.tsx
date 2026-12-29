import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, Star } from "lucide-react";
import type { Bot, Grupo } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { Modal } from "@/componentes/Modal";
import { useLoja } from "@/estado/loja";
import { emLista } from "@/estado/util";
import { filtrar } from "./CampoMensagem.logica";
import { CenaDoModo, MODOS } from "./ModalCriarGrupo.cenas";
import "./ModalCriarGrupo.css";

/** Com mais bots que isso, achar um pede busca. */
const PEDE_BUSCA = 7;

export function ModalCriarGrupo() {
  const aberto = useLoja((s) => s.modalCriarGrupo);
  const editandoId = useLoja((s) => s.grupoEmEdicaoId);
  const fechar = () => useLoja.setState({ modalCriarGrupo: false, grupoEmEdicaoId: null });

  return (
    <Modal
      aberto={aberto}
      aoMudarAberto={(v) => !v && fechar()}
      titulo={editandoId ? "Editar grupo" : "Novo grupo"}
      largura={560}
      className="tb-grupo-modal"
    >
      {aberto && <Formulario key={editandoId ?? "novo"} editandoId={editandoId} aoFechar={fechar} />}
    </Modal>
  );
}

function Formulario({ editandoId, aoFechar }: { editandoId: string | null; aoFechar: () => void }) {
  const bots = useLoja((s) => s.bots);
  const grupo = useLoja((s) => s.grupos.find((g) => g.id === editandoId) ?? null);
  const criarGrupo = useLoja((s) => s.criarGrupo);
  const atualizarGrupo = useLoja((s) => s.atualizarGrupo);

  const [nome, setNome] = useState(grupo?.nome ?? "");
  const [membros, setMembros] = useState<string[]>(grupo?.membros ?? []);
  const [modo, setModo] = useState<Grupo["modo"]>(grupo?.modo ?? "todos");
  const [liderId, setLiderId] = useState<string | null>(grupo?.liderId ?? null);
  const [busca, setBusca] = useState("");
  const [salvando, setSalvando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);
  const quantosNoInicio = useRef(membros.length);

  // Quem está aqui: os visíveis, mais os ocultos que já eram do grupo.
  const [doInicio] = useState(() => new Set(grupo?.membros ?? []));
  const disponiveis = useMemo(() => bots.filter((b) => !b.oculto || doInicio.has(b.id)), [bots, doInicio]);
  const achados = filtrar(disponiveis, busca, (b) => b.nome);
  const escolhidos = membros.map((id) => bots.find((b) => b.id === id)).filter((b): b is Bot => !!b);
  const lider = escolhidos.find((b) => b.id === liderId) ?? escolhidos[0] ?? null;
  const nomeSugerido = escolhidos.length >= 2 ? emLista(escolhidos.map((b) => b.nome)).slice(0, 80) : "";
  const falta = Math.max(0, 2 - escolhidos.length);
  const nada =
    !!grupo &&
    (nome.trim() || grupo.nome) === grupo.nome &&
    modo === grupo.modo &&
    (modo !== "lider" || lider?.id === grupo.liderId) &&
    membros.join() === grupo.membros.join();

  // Outra pessoa apagou o grupo enquanto a janela estava aberta.
  const sumiu = !!editandoId && !grupo;
  useEffect(() => {
    if (!sumiu) return;
    useLoja.getState().notificar("Esse grupo não existe mais", "Ele foi apagado enquanto você editava.");
    aoFechar();
  }, [sumiu, aoFechar]);

  // Escolher o líder aparece no fim: rola até lá.
  useEffect(() => {
    if (modo === "lider" && quantosNoInicio.current >= 0) fimRef.current?.scrollIntoView({ block: "nearest" });
  }, [modo]);

  const alternar = (id: string) => setMembros((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (falta || salvando || nada) return;
    setSalvando(true);
    const conversa = { modo, liderId: modo === "lider" ? (lider?.id ?? null) : null };
    const nomeFinal = nome.trim() || grupo?.nome || nomeSugerido;
    const deu = grupo
      ? await atualizarGrupo(grupo.id, { nome: nomeFinal, membros, ...conversa })
      : await criarGrupo(nomeFinal, membros, conversa);
    setSalvando(false);
    if (deu) aoFechar();
  };

  return (
    <form className="tb-grupo" onSubmit={(e) => void salvar(e)}>
      <div className="tb-grupo__corpo rolavel">
        <label className="tb-grupo__rotulo" htmlFor="tb-grupo-nome">
          Nome do grupo
        </label>
        <Campo
          id="tb-grupo-nome"
          autoFocus={!editandoId && !window.matchMedia("(pointer: coarse)").matches}
          maxLength={80}
          placeholder={nomeSugerido || "Ex.: Marketing da semana"}
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          className="tb-grupo__nome"
        />

        <div className="tb-grupo__linha">
          <span className="tb-grupo__rotulo" id="tb-grupo-quem">
            Quem participa
          </span>
          <span className="tb-grupo__contagem" aria-live="polite">
            {escolhidos.length === 0 ? "Escolha 2 ou mais" : escolhidos.length === 1 ? "1 escolhido" : `${escolhidos.length} escolhidos`}
          </span>
        </div>

        {disponiveis.length > PEDE_BUSCA && (
          <Campo
            pilula
            iconeEsquerda={<Search size={14} />}
            aria-label="Procurar bot"
            placeholder="Procurar bot"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            className="tb-grupo__busca"
          />
        )}

        <div className="tb-grupo__bots rolavel" role="group" aria-labelledby="tb-grupo-quem">
          {achados.length === 0 && (
            <p className="tb-grupo__vazio">{disponiveis.length ? `Nenhum bot com “${busca.trim()}”.` : "Crie um bot para montar um grupo."}</p>
          )}
          {achados.map((b) => {
            const posicao = membros.indexOf(b.id);
            const dentro = posicao >= 0;
            return (
              <label key={b.id} className="tb-grupo__bot">
                <AvatarBot forma={b.forma} cor={b.cor} tamanho={32} humor={dentro ? "atento" : "descanso"} reage={false} fundoRecorte="var(--fundo)" />
                <span className="tb-grupo__bot-textos">
                  <span className="tb-grupo__bot-nome">{b.nome}</span>
                  {b.resumo && <span className="tb-grupo__bot-resumo">{b.resumo}</span>}
                </span>
                <input type="checkbox" className="sr-only" checked={dentro} onChange={() => alternar(b.id)} />
                <span className="tb-grupo__marca" aria-hidden="true">
                  {dentro && (modo === "todos" ? posicao + 1 : <Check size={13} strokeWidth={3} />)}
                </span>
              </label>
            );
          })}
        </div>

        <fieldset className="tb-grupo__modos">
          <legend className="tb-grupo__rotulo">Como eles conversam</legend>
          {MODOS.map((m) => (
            <label key={m.id} className="tb-grupo__modo">
              <input type="radio" name="modo" className="sr-only" checked={modo === m.id} onChange={() => setModo(m.id)} />
              <CenaDoModo modo={m.id} bots={escolhidos.length ? escolhidos : disponiveis} />
              <span className="tb-grupo__modo-textos">
                <span className="tb-grupo__modo-nome">{m.nome}</span>
                <span className="tb-grupo__modo-explica">{m.explica}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {modo === "lider" && escolhidos.length > 0 && (
          <fieldset className="tb-grupo__lider">
            <legend className="tb-grupo__rotulo">Quem decide</legend>
            {escolhidos.map((b) => (
              <label key={b.id} className="tb-grupo__chip">
                <input type="radio" name="lider" className="sr-only" checked={lider?.id === b.id} onChange={() => setLiderId(b.id)} />
                <AvatarBot forma={b.forma} cor={b.cor} tamanho={20} humor="descanso" reage={false} />
                <span>{b.nome}</span>
                {lider?.id === b.id && <Star size={12} fill="currentColor" aria-hidden="true" />}
              </label>
            ))}
          </fieldset>
        )}
        <div ref={fimRef} />
      </div>

      <div className="tb-grupo__pe">
        <span className="tb-grupo__falta" role="status">
          {falta === 2 ? "Escolha pelo menos 2 bots" : falta === 1 ? "Falta escolher mais um" : ""}
        </span>
        <Botao variante="fantasma" onClick={aoFechar}>
          Cancelar
        </Botao>
        <Botao type="submit" variante="primario" disabled={falta > 0 || salvando || nada} className="tb-grupo__salvar">
          {salvando ? "Salvando…" : grupo ? "Salvar" : "Criar grupo"}
        </Botao>
      </div>
    </form>
  );
}
