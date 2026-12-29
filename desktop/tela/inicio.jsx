import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "@/estilo/base.css";
import { Entrada, CabecaDaEntrada, usePalco } from "@/telas/entrada/Entrada";
import { BotaoGrande, CampoDeEntrada, RostoDoTimo } from "@/telas/entrada/pecas";
import { Botao } from "@/componentes/Botao";
import "./inicio.css";

const tema = matchMedia("(prefers-color-scheme: dark)");
function aplicar() { document.documentElement.dataset.tema = tema.matches ? "escuro" : "claro"; }
aplicar();
tema.addEventListener("change", aplicar);
document.documentElement.dataset.sistema = /Mac/.test(navigator.userAgent) ? "mac" : "outro";

function Escolha({ anterior }) {
  const [remoto, mudar] = useState(false);
  const [valor, editar] = useState("");
  const [erro, avisar] = useState("");
  const [espera, esperar] = useState("");
  const palco = usePalco();
  async function entrar(evento) {
    evento.preventDefault();
    if (espera) return;
    if (remoto && !valor.trim()) return avisar("Cole o endereço do seu Timobot.");
    avisar("");
    esperar(remoto ? "Conferindo o endereço…" : "Ligando o Timobot neste computador…");
    const motivo = await (remoto ? window.timobot.entrar(valor) : window.timobot.ligar());
    esperar("");
    if (motivo) { avisar(motivo); palco.current?.negar(); }
  }
  return <>
    <CabecaDaEntrada rosto={<RostoDoTimo />} titulo={remoto ? "Entrar no meu servidor" : "Onde usar o Timobot?"}>
      {remoto ? "Use o endereço que você abre no navegador." : "Se usar aqui, suas conversas e arquivos ficam neste computador."}
    </CabecaDaEntrada>
    <form className="tb-ent__form" onSubmit={entrar} noValidate>
      {remoto && <CampoDeEntrada rotulo="Endereço do Timobot" placeholder="https://bots.empresa.com.br" value={valor}
        autoFocus spellCheck={false} disabled={!!espera} onChange={(e) => { editar(e.target.value); avisar(""); }} />}
      {remoto && /^http:\/\//i.test(valor.trim()) && <p className="tb-inicio__aviso">O endereço usa HTTP, sem criptografia. Continue só se confiar na rede.</p>}
      <p role="alert" className="tb-inicio__erro">{erro}</p>
      <BotaoGrande enviando={!!espera}>{remoto ? "Entrar" : "Usar neste computador"}</BotaoGrande>
      <div className="tb-ent__rodape">
        <Botao larguraTotal tamanho="lg" variante={remoto ? "fantasma" : "contorno"} disabled={!!espera}
          onClick={() => { mudar(!remoto); avisar(""); }}>{remoto ? "Voltar" : "Entrar no meu servidor"}</Botao>
        {!remoto && anterior && <Botao larguraTotal tamanho="lg" variante="fantasma" disabled={!!espera}
          onClick={() => window.timobot.voltar()}>Voltar para {anterior}</Botao>}
      </div>
      <p role="status">{espera}</p>
    </form>
  </>;
}

/** Abrindo um servidor já escolhido, ou dizendo por que não deu. */
function Ligacao({ estado, trocar }) {
  const falhou = estado.fase === "falha";
  return <>
    <CabecaDaEntrada rosto={<RostoDoTimo humor={falhou ? "triste" : "atento"} />} titulo={falhou ? "Não deu para abrir" : "Abrindo o Timobot"}>
      {estado.nome}
    </CabecaDaEntrada>
    <div className="tb-ent__form">
      {falhou ? <>
        <p role="alert" className="tb-inicio__erro">{estado.motivo}</p>
        <BotaoGrande type="button" aoClicar={() => window.timobot.voltar()}>Tentar de novo</BotaoGrande>
        <Botao larguraTotal tamanho="lg" variante="fantasma" onClick={trocar}>Escolher outro lugar</Botao>
      </> : <p role="status">Um instante…</p>}
    </div>
  </>;
}

function Inicio() {
  const [estado, atualizar] = useState(null);
  const [trocando, trocar] = useState(false);
  React.useEffect(() => {
    const receber = (novo) => { atualizar(novo); trocar(false); };
    window.timobot.aoMudar(receber);
    void window.timobot.estado().then(receber);
  }, []);
  const aberto = estado?.fase === "aberto";
  const cores = estado?.cores;
  return <>
    <header className="tb-barra" style={cores && { background: cores.fundo, color: cores.texto }}>
      <button type="button" onClick={() => window.timobot.menu()} aria-label="Menu do Timobot" title="Menu do Timobot">☰</button>
      <span>{aberto ? estado.nome : "Timobot"}</span>
    </header>
    {estado && !aberto && <Entrada key={estado.fase === "escolha" || trocando ? "escolha" : "ligacao"}>
      {estado.fase === "escolha" || trocando ? <Escolha anterior={estado.anterior} /> : <Ligacao estado={estado} trocar={() => trocar(true)} />}
    </Entrada>}
  </>;
}
createRoot(document.querySelector("#raiz")).render(<Inicio />);
