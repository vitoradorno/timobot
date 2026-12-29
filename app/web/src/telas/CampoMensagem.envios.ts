/**
 * Anexos esperando o envio, separados por conversa: trocar de conversa não perde o que já subiu.
 * A loja geral só recebe os arquivos no instante de enviar.
 */
import { create } from "zustand";
import type { Anexo } from "@comum/tipos";
import { useLoja } from "@/estado/loja";
import { uid } from "@/estado/fatias/apoio";
import { base } from "@/estado/rota";

export const LIMITE_BYTES = 25 * 1024 * 1024;
export const GRANDE_DEMAIS = "Passa de 25 MB";

export interface Envio {
  chave: string;
  conversaId: string;
  nome: string;
  tamanho: number;
  mime: string;
  /** endereço local da imagem, para a miniatura aparecer antes de subir */
  previa: string | null;
  /** de 0 a 1 */
  andamento: number;
  erro: string | null;
  /** preenchido quando terminou de subir */
  anexo: Anexo | null;
}

export const useEnvios = create<{ envios: Envio[] }>(() => ({ envios: [] }));

const arquivos = new Map<string, File>();
const emCurso = new Map<string, { abort(): void }>();

function mudar(chave: string, parcial: Partial<Envio>) {
  useEnvios.setState((s) => ({ envios: s.envios.map((e) => (e.chave === chave ? { ...e, ...parcial } : e)) }));
}

function subir(chave: string) {
  const arquivo = arquivos.get(chave);
  if (!arquivo) return;
  if (arquivo.size > LIMITE_BYTES) return mudar(chave, { erro: GRANDE_DEMAIS });
  mudar(chave, { erro: null, andamento: 0 });
  if (useLoja.getState().modoExemplo) return fingirSubida(chave, arquivo);

  // `fetch` não conta o andamento do envio.
  const pedido = new XMLHttpRequest();
  emCurso.set(chave, pedido);
  pedido.open("POST", `${base()}/api/anexos`);
  pedido.setRequestHeader("X-Nome", encodeURIComponent(arquivo.name));
  pedido.setRequestHeader("Content-Type", arquivo.type || "application/octet-stream");
  pedido.upload.onprogress = (ev) => ev.lengthComputable && mudar(chave, { andamento: ev.loaded / ev.total });
  pedido.onload = () => {
    emCurso.delete(chave);
    let corpo: (Anexo & { erro?: string }) | null = null;
    try {
      corpo = JSON.parse(pedido.responseText) as Anexo & { erro?: string };
    } catch {
      corpo = null;
    }
    if (pedido.status >= 200 && pedido.status < 300 && corpo?.id) mudar(chave, { andamento: 1, anexo: corpo });
    else mudar(chave, { erro: pedido.status === 413 ? GRANDE_DEMAIS : corpo?.erro || "Não foi" });
  };
  pedido.onerror = () => {
    emCurso.delete(chave);
    mudar(chave, { erro: "Sem conexão" });
  };
  pedido.send(arquivo);
}

function fingirSubida(chave: string, arquivo: File) {
  let andamento = 0;
  const relogio = window.setInterval(() => {
    andamento = Math.min(1, andamento + 0.2);
    if (andamento < 1) return mudar(chave, { andamento });
    window.clearInterval(relogio);
    emCurso.delete(chave);
    const envio = useEnvios.getState().envios.find((e) => e.chave === chave);
    mudar(chave, {
      andamento: 1,
      anexo: {
        id: uid("anx"),
        nome: arquivo.name,
        mime: arquivo.type || "application/octet-stream",
        tamanho: arquivo.size,
        url: envio?.previa ?? URL.createObjectURL(arquivo),
      },
    });
  }, 160);
  emCurso.set(chave, { abort: () => window.clearInterval(relogio) });
}

export function anexarArquivos(conversaId: string, lista: File[]) {
  for (const arquivo of lista) {
    const chave = uid("env");
    arquivos.set(chave, arquivo);
    const envio: Envio = {
      chave,
      conversaId,
      // Imagem colada chega sem nome próprio.
      nome: arquivo.name || "imagem.png",
      tamanho: arquivo.size,
      mime: arquivo.type || "application/octet-stream",
      previa: arquivo.type.startsWith("image/") ? URL.createObjectURL(arquivo) : null,
      andamento: 0,
      erro: null,
      anexo: null,
    };
    useEnvios.setState((s) => ({ envios: [...s.envios, envio] }));
    subir(chave);
  }
}

export const tentarDeNovo = (chave: string) => subir(chave);

export function tirarEnvio(chave: string) {
  emCurso.get(chave)?.abort();
  emCurso.delete(chave);
  arquivos.delete(chave);
  const envio = useEnvios.getState().envios.find((e) => e.chave === chave);
  if (envio?.previa) URL.revokeObjectURL(envio.previa);
  useEnvios.setState((s) => ({ envios: s.envios.filter((e) => e.chave !== chave) }));
}

/** Anexos que já existem (um envio que falhou e voltou, um exemplo) entram na lista da conversa. */
export function devolverAnexos(conversaId: string, anexos: Anexo[]) {
  useEnvios.setState((s) => {
    const tem = new Set(s.envios.map((e) => e.anexo?.id));
    const novos = anexos
      .filter((a) => !tem.has(a.id))
      .map<Envio>((a) => ({
        chave: uid("env"),
        conversaId,
        nome: a.nome,
        tamanho: a.tamanho,
        mime: a.mime,
        previa: a.mime.startsWith("image/") ? a.url : null,
        andamento: 1,
        erro: null,
        anexo: a,
      }));
    return { envios: [...s.envios, ...novos] };
  });
}

let entregando = false;

/** Envia o texto com os anexos prontos desta conversa. */
export function enviarComAnexos(conversaId: string, texto: string) {
  const prontos = useEnvios.getState().envios.filter((e) => e.conversaId === conversaId && e.anexo);
  for (const e of prontos) arquivos.delete(e.chave);
  useEnvios.setState((s) => ({ envios: s.envios.filter((e) => !prontos.includes(e)) }));
  entregando = true;
  // A loja lê os anexos antes do primeiro `await`.
  useLoja.setState({ anexosPendentes: prontos.map((e) => e.anexo!) });
  void useLoja.getState().enviarMensagem(texto, conversaId);
  entregando = false;
}

// Quem mais puser anexo na loja (um envio que falhou e devolveu) aparece no campo daquela conversa.
useLoja.subscribe((s, antes) => {
  if (entregando || s.anexosPendentes === antes.anexosPendentes || s.anexosPendentes.length === 0) return;
  if (!s.conversaAtivaId) return;
  const anexos = s.anexosPendentes;
  entregando = true;
  useLoja.setState({ anexosPendentes: [] });
  entregando = false;
  devolverAnexos(s.conversaAtivaId, anexos);
});
