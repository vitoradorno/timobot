import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, FolderPlus, House, Upload } from "lucide-react";
import type { ArquivoDoComputador, PastaDoComputador } from "@comum/computador";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { Dica } from "@/componentes/Dica";
import { ErroApi } from "@/estado/api";
import { useLoja } from "@/estado/loja";
import { apiComputador } from "../api";
import { Envios } from "./Envios";
import { useEnvios } from "./filaDeEnvios";
import { Lista } from "./Lista";
import { Previa } from "./Previa";
import { juntar, migalhas, type Ordem, ordenar, pastaDe } from "./regras";
import "./Arquivos.css";

const OLHAR_DE_NOVO_MS = 5000;
const SEM_ITENS: ArquivoDoComputador[] = [];
/** Abaixo disto a prévia cobre a lista em vez de dividir o espaço. */
const LARGURA_PARA_DOIS = 680;

const avisar = (titulo: string, e: unknown) =>
  useLoja.getState().notificar(titulo, e instanceof Error ? e.message : "Tente de novo.");

/** Pasta de trabalho do bot. Abre mesmo com o computador dormindo. */
export function Arquivos({ bot, celular }: { bot: Bot; celular: boolean }) {
  const [caminho, setCaminho] = useState("");
  const [pasta, setPasta] = useState<PastaDoComputador | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ordem, setOrdem] = useState<Ordem>({ por: "nome", crescente: true });
  const [abertoEm, setAbertoEm] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [apagando, setApagando] = useState<ArquivoDoComputador | null>(null);
  const [soltando, setSoltando] = useState(false);
  const [largura, setLargura] = useState(900);
  const raiz = useRef<HTMLDivElement>(null);
  const escolher = useRef<HTMLInputElement>(null);
  const enviar = useEnvios((s) => s.enviar);
  const prontos = useEnvios((s) => s.envios.filter((e) => e.botId === bot.id && e.estado === "pronto").length);

  const caminhoAgora = useRef(caminho);
  caminhoAgora.current = caminho;

  const olhar = useCallback(async () => {
    const pedido = caminhoAgora.current;
    try {
      const nova = await apiComputador().listar(bot.id, pedido);
      if (caminhoAgora.current !== pedido) return;
      setPasta(nova);
      setErro(null);
    } catch (e) {
      if (caminhoAgora.current !== pedido) return;
      if (e instanceof ErroApi && e.status === 404 && pedido) {
        // Alguém apagou a pasta aberta: sobe para a de cima em vez de mostrar um erro.
        useLoja.getState().notificar("A pasta não está mais aqui", "Ela foi apagada ou mudou de nome.");
        setCaminho(pastaDe(pedido));
        return;
      }
      setErro(e instanceof Error ? e.message : "A pasta não abriu.");
    }
  }, [bot.id]);

  useEffect(() => {
    setPasta((p) => (p?.caminho === caminho ? p : null));
    setAbertoEm(null);
    setCriando(false);
    void olhar();
    const relogio = window.setInterval(() => !document.hidden && void olhar(), OLHAR_DE_NOVO_MS);
    return () => window.clearInterval(relogio);
  }, [caminho, olhar]);

  useEffect(() => {
    if (prontos) void olhar();
  }, [olhar, prontos]);

  useEffect(() => {
    if (!raiz.current) return;
    const vigia = new ResizeObserver(([e]) => setLargura(e.contentRect.width));
    vigia.observe(raiz.current);
    return () => vigia.disconnect();
  }, []);

  const itens = useMemo(() => ordenar(pasta?.itens ?? SEM_ITENS, ordem), [ordem, pasta]);
  const nomes = useMemo(() => itens.map((i) => i.nome), [itens]);
  // O arquivo aberto continua na prévia mesmo depois de sumir da lista: quem avisa é ela.
  const ultimoAberto = useRef<ArquivoDoComputador | null>(null);
  const naLista = itens.find((i) => i.caminho === abertoEm);
  if (naLista) ultimoAberto.current = naLista;
  const aberto = abertoEm ? (naLista ?? ultimoAberto.current) : null;

  const abrir = (item: ArquivoDoComputador) => (item.tipo === "pasta" ? setCaminho(item.caminho) : setAbertoEm(item.caminho));

  const renomear = async (item: ArquivoDoComputador, nome: string) => {
    const novo = juntar(caminho, nome);
    setPasta((p) => p && { ...p, itens: p.itens.map((i) => (i.caminho === item.caminho ? { ...i, nome, caminho: novo } : i)) });
    if (abertoEm === item.caminho) setAbertoEm(novo);
    try {
      await apiComputador().mover(bot.id, item.caminho, novo);
    } catch (e) {
      avisar("O nome não mudou", e);
    }
    void olhar();
  };

  const apagar = async (item: ArquivoDoComputador) => {
    if (abertoEm === item.caminho) setAbertoEm(null);
    setPasta((p) => p && { ...p, itens: p.itens.filter((i) => i.caminho !== item.caminho) });
    try {
      await apiComputador().apagar(bot.id, item.caminho);
    } catch (e) {
      avisar("Não apagou", e);
    }
    void olhar();
  };

  const criarPasta = async (nome: string) => {
    setCriando(false);
    try {
      await apiComputador().criarPasta(bot.id, juntar(caminho, nome));
    } catch (e) {
      avisar("A pasta não foi criada", e);
    }
    void olhar();
  };

  const temArquivo = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const soltar = (e: DragEvent) => {
    if (!temArquivo(e)) return;
    e.preventDefault();
    setSoltando(false);
    const entradas = [...e.dataTransfer.items].map((i) => ({ pasta: i.webkitGetAsEntry()?.isDirectory, arquivo: i.getAsFile() }));
    const arquivos = entradas.flatMap((x) => (x.arquivo && !x.pasta ? [x.arquivo] : []));
    if (entradas.some((x) => x.pasta)) useLoja.getState().notificar("Pastas não sobem inteiras", "Crie a pasta aqui e solte os arquivos dentro dela.");
    if (arquivos.length) enviar(bot.id, caminho, arquivos);
  };

  const dividido = largura >= LARGURA_PARA_DOIS;
  const fecharPrevia = () => {
    setAbertoEm(null);
    // O foco volta para a linha de onde a prévia saiu.
    requestAnimationFrame(() => raiz.current?.querySelector<HTMLElement>('.tb-pc-arq__abrir[tabindex="0"]')?.focus());
  };
  const onde = migalhas(caminho);

  return (
    <div
      ref={raiz}
      className={["tb-pc-arq", aberto && dividido ? "tb-pc-arq--dividido" : "", largura < 560 ? "tb-pc-arq--estreito" : ""].filter(Boolean).join(" ")}
      onDragEnter={(e) => temArquivo(e) && setSoltando(true)}
      onDragOver={(e) => temArquivo(e) && e.preventDefault()}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setSoltando(false)}
      onDrop={soltar}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !aberto || e.defaultPrevented) return;
        // Um Esc de cada vez: o primeiro fecha a prévia, e não o computador.
        e.preventDefault();
        fecharPrevia();
      }}
    >
      <div className="tb-pc-arq__lista-toda" inert={!!aberto && !dividido}>
        <div className="tb-pc-arq__topo">
          <nav className="tb-pc-arq__migalhas" aria-label="Pasta aberta">
            <Dica texto="Pasta de trabalho" lado="bottom" desativada={!caminho}>
              <button type="button" className="tb-pc-arq__migalha" aria-current={caminho ? undefined : "page"} onClick={() => setCaminho("")}>
                <House size={14} aria-hidden="true" />
                {caminho ? <span className="sr-only">Pasta de trabalho</span> : <span>Pasta de trabalho</span>}
              </button>
            </Dica>
            {onde.map((m, i) => (
              <span key={m.caminho} className={i < onde.length - 1 ? "tb-pc-arq__trecho" : "tb-pc-arq__trecho tb-pc-arq__trecho--fim"}>
                <ChevronRight size={13} aria-hidden="true" />
                <button
                  type="button"
                  className="tb-pc-arq__migalha"
                  title={m.nome}
                  aria-current={i === onde.length - 1 ? "page" : undefined}
                  onClick={() => setCaminho(m.caminho)}
                >
                  <span>{m.nome}</span>
                </button>
              </span>
            ))}
          </nav>
          <Dica texto="Nova pasta" lado="bottom">
            <BotaoIcone rotulo="Nova pasta" tamanho={28} disabled={!pasta} onClick={() => setCriando(true)}>
              <FolderPlus size={16} />
            </BotaoIcone>
          </Dica>
          <Botao tamanho="sm" variante="contorno" icone={<Upload size={13} />} disabled={!pasta} onClick={() => escolher.current?.click()}>
            Enviar
          </Botao>
          <input
            ref={escolher}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              enviar(bot.id, caminho, [...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </div>

        {erro && !pasta ? (
          <div className="tb-pc-arq__vazia" role="alert">
            <p>{erro}</p>
            <Botao variante="primario" onClick={() => void olhar()}>
              Tentar de novo
            </Botao>
          </div>
        ) : !pasta ? (
          <Esqueleto />
        ) : !itens.length && !criando ? (
          <div className="tb-pc-arq__vazia">
            {caminho ? null : <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={72} humor="descanso" reage={false} />}
            <h3>{caminho ? "Pasta vazia" : "Nada por aqui ainda"}</h3>
            <p>
              {caminho
                ? celular
                  ? "Envie um arquivo para começar."
                  : "Arraste arquivos para cá ou use o botão Enviar."
                : `Tudo que ${bot.nome} baixar ou criar aparece aqui. Você também pode mandar arquivos.`}
            </p>
          </div>
        ) : (
          <Lista
            botId={bot.id}
            itens={itens}
            nomes={nomes}
            cortada={pasta.cortada}
            ordem={ordem}
            aberto={abertoEm}
            criando={criando}
            celular={celular}
            aoOrdenar={setOrdem}
            aoAbrir={abrir}
            aoRenomear={(item, nome) => void renomear(item, nome)}
            aoApagar={setApagando}
            aoCriar={(nome) => void criarPasta(nome)}
            aoDesistirDeCriar={() => setCriando(false)}
          />
        )}
        <Envios botId={bot.id} />
      </div>

      {aberto && <Previa key={aberto.caminho} botId={bot.id} arquivo={aberto} sumiu={!!pasta && !naLista && pasta.caminho === pastaDe(aberto.caminho)} cobre={!dividido} aoFechar={fecharPrevia} />}

      {soltando && (
        <div className="tb-pc-arq__solte" aria-hidden="true">
          <Upload size={22} />
          <span>Solte para guardar em {onde.at(-1)?.nome ?? "Pasta de trabalho"}</span>
        </div>
      )}
      {apagando && (
        <DialogoConfirmar
          titulo={apagando.tipo === "pasta" ? "Apagar a pasta?" : "Apagar o arquivo?"}
          texto={
            <>
              <strong className="tb-pc-arq__nome-apagado">{apagando.nome}</strong> {apagando.tipo === "pasta" ? "e tudo que está dentro somem" : "some"} do computador. Não dá para desfazer.
            </>
          }
          acao="Apagar"
          perigo
          aoConfirmar={() => void apagar(apagando)}
          aoFechar={() => setApagando(null)}
        />
      )}
    </div>
  );
}

function Esqueleto() {
  return (
    <div className="tb-pc-arq__esqueleto" role="status">
      <span className="sr-only">Abrindo a pasta</span>
      {[42, 61, 35, 54, 47, 38].map((largura) => (
        <span key={largura}>
          <i />
          <i style={{ width: `${largura}%` }} />
        </span>
      ))}
    </div>
  );
}
