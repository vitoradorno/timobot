// Ponte da tela do servidor: só leva avisos e cores para o programa, nunca traz nada.
// No Electron não existe Web Push, então os avisos saem dos mesmos eventos que a tela já recebe.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("timobotMesa", { contar: (dado) => ipcRenderer.send("evento", dado) });
contextBridge.executeInMainWorld({
  func: () => {
    const Nativo = window.WebSocket;
    window.WebSocket = class extends Nativo {
      constructor(...argumentos) {
        super(...argumentos);
        const caminho = new URL(this.url).pathname;
        if (!caminho.endsWith("/ws")) return;
        this.addEventListener("message", ({ data }) => {
          if (typeof data !== "string" || !data.includes('"notificacao"')) return;
          try {
            const e = JSON.parse(data);
            if (e.tipo === "notificacao") window.timobotMesa.contar({ tipo: "aviso", titulo: e.titulo, texto: e.texto, conversaId: e.conversaId, base: caminho.slice(0, -3) });
          } catch {
            // Mensagem que não é nossa.
          }
        });
      }
    };
  },
});

// A barra de título acompanha o tema escolhido dentro do app.
addEventListener("DOMContentLoaded", () => {
  const contar = () => {
    const estilo = getComputedStyle(document.documentElement);
    const [fundo, texto] = ["--fundo-lateral", "--texto"].map((v) => estilo.getPropertyValue(v).trim());
    if (fundo && texto) ipcRenderer.send("evento", { tipo: "cores", fundo, texto });
  };
  new MutationObserver(contar).observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema", "class"] });
  contar();
});
