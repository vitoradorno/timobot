import type { AparelhoComAviso } from "@comum/paravoce";
import type { PreferenciasAviso } from "../../../servidor/avisos/decidir";
import { comCorpo, pedirNoEspaco } from "./api";
import { useConta } from "./conta";
import { useRota } from "./rota";
import { create } from "zustand";

export type Dados = { chave: string; preferencias: PreferenciasAviso; fuso: string };
type Convite = Event & { prompt(): Promise<unknown> };
export const useInstalar = create<{ convite: Convite | null }>(() => ({ convite: null }));

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    useInstalar.setState({ convite: e as Convite });
  });
  window.addEventListener("appinstalled", () => useInstalar.setState({ convite: null }));
}

export function acompanharAvisos(espaco: string, conversa: string | null) {
  if (navigator.serviceWorker) void navigator.serviceWorker.register("/sw.js").catch(() => {});
  const janela = crypto.randomUUID?.() ?? String(Math.random());
  const contar = (ativa: boolean) => {
    if (!useConta.getState().inicio?.conta) return;
    const init = comCorpo("POST", { janela, conversa, ativa });
    void pedirNoEspaco(espaco, "/avisos/presenca", { ...init, keepalive: true }).catch(() => {});
  };
  const renovar = () => contar(!document.hidden);
  const sair = () => contar(false);
  renovar();
  const relogio = setInterval(() => { if (!document.hidden) renovar(); }, 20000);
  document.addEventListener("visibilitychange", renovar);
  window.addEventListener("pagehide", sair);
  return () => {
    clearInterval(relogio);
    document.removeEventListener("visibilitychange", renovar);
    window.removeEventListener("pagehide", sair);
    sair();
  };
}

const local = "timobot.aparelho";
export function pedirAviso<T>(rota: string, init?: RequestInit) {
  const { rota: atual } = useRota.getState();
  if (atual.tela !== "espaco") throw new Error("Abra um espaço para ajustar os avisos.");
  return pedirNoEspaco<T>(atual.espacoId, "/avisos/" + rota, init);
}

export function aparelhos() {
  return pedirAviso<AparelhoComAviso[]>("aparelhos?atual=" + encodeURIComponent(localStorage.getItem(local) ?? ""));
}

export function situacao() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!window.isSecureContext) return "inseguro";
  if (ios && !matchMedia("(display-mode: standalone)").matches && !(navigator as Navigator & { standalone?: boolean }).standalone)
    return "iphone";
  if (!navigator.serviceWorker || !window.Notification || !window.PushManager) return "incompativel";
  if (Notification.permission === "denied") return "bloqueado";
  return "pronto";
}

export function navegador() {
  const ua = navigator.userAgent;
  return /Edg/.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" :
    /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Navegador";
}

export async function ligar(chave: string) {
  if (await Notification.requestPermission() !== "granted") throw new Error("A permissão não foi dada. Confira os ajustes do navegador.");
  await navigator.serviceWorker.register("/sw.js");
  const registro = await navigator.serviceWorker.ready;
  const assinatura = await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
  const sistema = navigator.userAgent.match(/Android|iPhone|iPad|Windows|Macintosh|Linux/)?.[0].replace("Macintosh", "Mac");
  const aparelho = navegador() + (sistema ? " no " + sistema : "");
  const { id } = await pedirAviso<{ id: string }>("inscricao", comCorpo("POST", { ...assinatura.toJSON(), aparelho }));
  localStorage.setItem(local, id);
}

export async function remover(a: AparelhoComAviso) {
  await pedirAviso("inscricao/" + a.id, { method: "DELETE" });
  if (a.atual) {
    localStorage.removeItem(local);
    const registro = await navigator.serviceWorker?.getRegistration();
    await (await registro?.pushManager.getSubscription())?.unsubscribe();
  }
}

// A entrada troca a URL antes de montar a tela do espaço.
let atalho = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("atalho");
export function consumirAtalho() {
  const pedido = atalho;
  atalho = null;
  return pedido === "avisos" || pedido === "geral" ? pedido : null;
}
