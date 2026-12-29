import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@/estilo/base.css";
import { Barreira } from "@/componentes/Barreira";
import { App } from "./App";

const quebrou = (
  <main className="tb-quebrou" role="alert">
    <h1>Esta tela parou de funcionar</h1>
    <p>Suas conversas e arquivos continuam guardados.</p>
    <button type="button" className="tb-botao tb-botao--primario tb-botao--lg tb-botao--pilula" onClick={() => location.reload()}>
      Abrir de novo
    </button>
  </main>
);

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <Barreira reserva={quebrou}>
      <App />
    </Barreira>
  </StrictMode>,
);
