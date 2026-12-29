/** A única lista de atalhos do app. Mudou uma tecla em algum lugar, muda aqui. */

export interface Atalho {
  titulo: string;
  /** `Mod` é Ctrl no Windows e no Linux, e ⌘ no Mac */
  teclas: string[];
  /** escolha entre teclas: aparece "ou" no lugar do "+" */
  ou?: boolean;
}

export const GRUPOS_DE_ATALHOS: Array<{ grupo: string; atalhos: Atalho[] }> = [
  {
    grupo: "Em qualquer lugar",
    atalhos: [
      { titulo: "Busca rápida", teclas: ["Mod", "K"] },
      { titulo: "Criar um bot", teclas: ["Alt", "N"] },
      { titulo: "Abrir configurações", teclas: ["Mod", ","] },
      { titulo: "Mostrar ou esconder o painel da direita", teclas: ["Mod", "Alt", "B"] },
      { titulo: "Mudar a barra lateral", teclas: ["Mod", "\\"] },
      { titulo: "Ver estes atalhos", teclas: ["?"] },
      { titulo: "Fechar o que está aberto", teclas: ["Esc"] },
    ],
  },
  {
    grupo: "Na conversa",
    atalhos: [
      { titulo: "Enviar a mensagem", teclas: ["Enter"] },
      { titulo: "Quebrar a linha", teclas: ["Shift", "Enter"] },
      { titulo: "Nova conversa", teclas: ["Alt", "Shift", "N"] },
      { titulo: "Fechar a conversa", teclas: ["Alt", "W"] },
      { titulo: "Procurar nesta conversa", teclas: ["Mod", "F"] },
      { titulo: "Perguntar sobre o trecho selecionado", teclas: ["Mod", "L"] },
      { titulo: "Responder um cartão de pergunta", teclas: ["A", "F"], ou: true },
    ],
  },
  {
    grupo: "Para você",
    atalhos: [
      { titulo: "Andar entre os itens", teclas: ["↑", "↓"], ou: true },
      { titulo: "Abrir o item", teclas: ["Enter"] },
      { titulo: "Permitir o pedido", teclas: ["P"] },
      { titulo: "Negar o pedido", teclas: ["N"] },
      { titulo: "Marcar como visto", teclas: ["E"] },
    ],
  },
  {
    grupo: "Computador e arquivos",
    atalhos: [
      { titulo: "Sair do controle do computador (duas vezes)", teclas: ["Alt", "Alt"] },
      { titulo: "Copiar células de uma planilha", teclas: ["Mod", "C"] },
      { titulo: "Passar os slides", teclas: ["←", "→"], ou: true },
    ],
  },
];

export const ehMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export const rotuloDaTecla = (tecla: string, mac = ehMac()) => (tecla === "Mod" ? (mac ? "⌘" : "Ctrl") : tecla);
