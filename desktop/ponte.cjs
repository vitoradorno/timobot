// Ponte da primeira tela (arquivo local). Só comandos com nome; o programa confere quem chamou.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("timobot", {
  estado: () => ipcRenderer.invoke("estado"),
  entrar: (valor) => ipcRenderer.invoke("entrar", valor),
  ligar: () => ipcRenderer.invoke("ligar"),
  voltar: () => ipcRenderer.invoke("voltar"),
  menu: () => ipcRenderer.send("menu"),
  aoMudar: (ouvir) => { ipcRenderer.on("estado", (_, estado) => ouvir(estado)); },
});
