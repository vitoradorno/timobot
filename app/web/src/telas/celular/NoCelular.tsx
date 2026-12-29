import { useEffect, useState } from "react";
import { X, Smartphone } from "lucide-react";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { enderecoDaConversa } from "@/estado/rota";
import { useLoja } from "@/estado/loja";
import { anexarArquivos } from "@/telas/CampoMensagem.envios";
import { instalado, nativo } from "./AbaCelular";
import { mandar, ouvirAparelho, type Recado } from "./aparelho";
import { voltar } from "./voltar";

const chave = "timobot.conviteCelular";
interface Partilha { texto: string; arquivos: { nome: string; mime: string; dados: string }[] }

/** O que outro app mandou pelo menu "Compartilhar" do Chrome (manifesto) chega no endereço. */
function doEndereco(): Partilha | null {
  if (typeof location === "undefined") return null;
  const busca = new URLSearchParams(location.search);
  const texto = ["compartilhar_titulo", "compartilhar_texto", "compartilhar_link"]
    .map((nome) => busca.get(nome)).filter(Boolean).join("\n").slice(0, 20_000);
  return texto ? { texto, arquivos: [] } : null;
}
let pendente = doEndereco();

const arquivo = ({ nome, mime, dados }: Partilha["arquivos"][number]) =>
  new File([Uint8Array.from(atob(dados), (c) => c.charCodeAt(0))], nome, { type: mime });

/** Avisa o app do tema, da janela do cofre e dos bots para os atalhos do ícone. */
function acompanharApp(receber: (p: Partilha) => void) {
  const largar = ouvirAparelho((r: Recado) => {
    if (r.tipo === "partilha") receber(r as unknown as Partilha);
    if (r.tipo === "voltar") mandar({ tipo: "voltar", ...voltar() });
  });
  mandar({ tipo: "pronto" });

  const tema = () => mandar({ tipo: "tema", escuro: document.documentElement.dataset.tema === "escuro" });
  const observar = new MutationObserver(tema);
  observar.observe(document.documentElement, { attributeFilter: ["data-tema"] });
  tema();

  let protegida = false;
  let atalhos = "";
  const contar = () => {
    const { modalConfiguracoes, bots } = useLoja.getState();
    if ((modalConfiguracoes === "cofre") !== protegida) {
      protegida = !protegida;
      mandar({ tipo: "protegida", sim: protegida });
    }
    const usados = bots.filter((b) => !b.oculto)
      .sort((a, b) => (b.ultima?.em ?? "").localeCompare(a.ultima?.em ?? "")).slice(0, 4)
      .map((b) => ({ nome: b.nome, destino: enderecoDaConversa(b.id) }));
    const resumo = JSON.stringify(usados);
    if (usados.length && resumo !== atalhos) {
      atalhos = resumo;
      mandar({ tipo: "atalhos", bots: usados });
    }
  };
  const parar = useLoja.subscribe(contar);
  contar();
  return () => {
    largar();
    parar();
    observar.disconnect();
  };
}

export function NoCelular() {
  const [mostrar, mudar] = useState(false);
  const [partilha, receber] = useState<Partilha | null>(pendente);
  const modal = useLoja((s) => s.modalConfiguracoes);
  const conversa = useLoja((s) => s.conversaAtivaId);

  useEffect(() => {
    // Abrir o app zera o número no ícone, onde ele existe.
    const zerar = () => { if (!document.hidden) void navigator.clearAppBadge?.().catch(() => {}); };
    zerar();
    document.addEventListener("visibilitychange", zerar);
    return () => document.removeEventListener("visibilitychange", zerar);
  }, []);

  useEffect(() => {
    if (nativo()) return acompanharApp(receber);
    if (instalado() || !window.isSecureContext || !/Android|iPhone|iPad/.test(navigator.userAgent)) return;
    const tempo = setTimeout(() => {
      try {
        if (!instalado() && !localStorage.getItem(chave) && !useLoja.getState().modalConfiguracoes) {
          localStorage.setItem(chave, "1");
          mudar(true);
        }
      } catch { /* Sem armazenamento, evite insistir. */ }
    }, 9000);
    return () => clearTimeout(tempo);
  }, []);

  if (modal || (!mostrar && !partilha)) return null;
  const dispensar = () => {
    pendente = null;
    mudar(false);
    receber(null);
  };
  const colocar = () => {
    if (!partilha || !conversa) return;
    const { bots, conversas, preencherCampo } = useLoja.getState();
    if (partilha.arquivos.length) anexarArquivos(conversa, partilha.arquivos.map(arquivo));
    const rascunho = [...bots, ...conversas].find((c) => c.id === conversa)?.rascunho;
    if (partilha.texto) preencherCampo([rascunho, partilha.texto].filter(Boolean).join("\n"));
    dispensar();
  };
  const oQue = partilha?.arquivos.length
    ? partilha.arquivos.length === 1 ? "o arquivo" : `os ${partilha.arquivos.length} arquivos`
    : "o texto";

  return (
    <aside className="tb-celular__convite" aria-label={partilha ? "Compartilhado com o Timobot" : "Instalar o Timobot"}>
      {partilha ? (
        <Botao variante="fantasma" disabled={!conversa} onClick={colocar}>
          {conversa ? `Colocar ${oQue} nesta conversa` : `Abra um bot para enviar ${oQue}`}
        </Botao>
      ) : (
        <Botao variante="fantasma" icone={<Smartphone size={16} />} onClick={() => {
          mudar(false);
          useLoja.setState({ modalConfiguracoes: "celular" });
        }}>Instalar o Timobot</Botao>
      )}
      <BotaoIcone rotulo="Dispensar" onClick={dispensar}><X size={16} /></BotaoIcone>
    </aside>
  );
}
