import { useEffect, useState } from "react";
import { Bell, CircleCheck, EllipsisVertical, Download, Share, SquarePlus, Smartphone, ScanQrCode } from "lucide-react";
import { Botao } from "@/componentes/Botao";
import { Segmentado } from "@/componentes/Segmentado";
import { useConta } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { useInstalar } from "@/estado/avisos";
import "./celular.css";

export const nativo = () => navigator.userAgent.includes("TimobotAndroid/");
export const instalado = () => nativo() || matchMedia("(display-mode: standalone)").matches ||
  !!(navigator as Navigator & { standalone?: boolean }).standalone;
const abrir = (modalConfiguracoes: string) => useLoja.setState({ modalConfiguracoes });

function Codigo({ endereco }: { endereco: string }) {
  const [imagem, mudar] = useState<string>();
  useEffect(() => {
    let ativo = true;
    mudar(undefined);
    void import("qrcode").then(qr => qr.toDataURL(endereco, { width: 384, margin: 4 }))
      .then(url => ativo && mudar(url)).catch(() => ativo && mudar(""));
    return () => { ativo = false; };
  }, [endereco]);
  return <div className="tb-celular__codigo">
    {imagem ? <img width="132" height="132" alt="Código QR do seu Timobot" src={imagem} /> :
      <span role="status">{imagem === "" ? "O código não abriu. Digite o endereço." : "Preparando código…"}</span>}
    <div><strong>Aponte a câmera do celular</strong><p>Confira o endereço antes de abrir.</p>{location.origin}</div>
  </div>;
}

export function AbaCelular() {
  const administra = useConta(s => s.inicio?.conta?.administraInstalacao);
  const [modo, escolher] = useState(/Android/.test(navigator.userAgent) ? "android" : "iphone");
  const [pronto, definir] = useState(instalado);
  const convite = useInstalar(s => s.convite);
  const [erro, falha] = useState(false);
  useEffect(() => {
    const concluir = () => definir(true);
    window.addEventListener("appinstalled", concluir);
    return () => window.removeEventListener("appinstalled", concluir);
  }, []);
  const local = /^(?:.*\.)?localhost\.?$|^127\.|^0\.0\.0\.0$|^\[::1?\]$/i.test(location.hostname);
  const link = "timobot://entrar?servidor=" + encodeURIComponent(location.origin);
  if (pronto) return <div className="tb-celular">
    <strong><CircleCheck size={18} /> O Timobot já está instalado.</strong>
    <p>Receba um aviso quando um bot terminar uma tarefa ou precisar de você.</p>
    {nativo() ? <><a href="timobot://avisos">Ajustar avisos deste espaço</a><a href="timobot://servidores">Trocar de servidor</a></> :
      <Botao icone={<Bell size={16} />} onClick={() => abrir("avisos")}>Ajustar avisos</Botao>}
  </div>;
  if (local) return <div className="tb-celular">
    <strong><Smartphone size={18} /> Este endereço só funciona neste aparelho.</strong>
    <p>{administra ? "Configure um endereço próprio em Instalação. Depois, abra esse endereço para ver o código QR." :
      "Peça a quem administra o Timobot para configurar um endereço próprio em Instalação."}</p>
    {administra && <Botao onClick={() => abrir("instalacao")}>Abrir Instalação</Botao>}
  </div>;
  return <div className="tb-celular">
    <Segmentado variante="caixa" valor={modo} aoMudar={escolher} opcoes={[
      { valor: "iphone", rotulo: "iPhone" }, { valor: "android", rotulo: "Android" }, { valor: "apk", rotulo: "App Android" }
    ]} />
    <Codigo endereco={modo === "apk" ? link : location.origin} />
    <ol>
      {modo === "iphone" ? <>
        <li><Share />No Safari, toque em Compartilhar.</li>
        <li><SquarePlus />Escolha Adicionar à Tela de Início e toque em Adicionar.</li>
      </> : modo === "android" ? <>
        <li><EllipsisVertical />Abra o menu do Chrome.</li>
        <li><Download />Toque em Adicionar à tela inicial e em Instalar.</li>
      </> : <>
        <li><Download />Instale o arquivo .apk que você recebeu de quem cuida do Timobot.</li>
        <li><ScanQrCode />Leia o código com a câmera ou digite o endereço no app. Confira antes de entrar.</li>
      </>}
      <li><Bell />Abra o Timobot pelo ícone. Em Configurações, escolha {modo === "apk" ? "Usar no celular" : "Avisos"} para receber avisos.</li>
    </ol>
    {modo === "apk" && /Android/.test(navigator.userAgent) && <a href={link}>Abrir no app Android</a>}
    {modo === "android" && convite && <Botao variante="primario" onClick={() => {
      void convite.prompt().catch(() => falha(true));
      useInstalar.setState({ convite: null });
    }}>Instalar neste aparelho</Botao>}
    {erro && <p role="alert">A instalação não abriu. Use o menu do Chrome.</p>}
    {!window.isSecureContext && <p>Para instalar pelo navegador e receber avisos, use um endereço com https://.</p>}
  </div>;
}
