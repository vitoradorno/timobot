import type { ITheme } from "@xterm/xterm";

/** Cores calmas: dão para ler no fundo do terminal, e nenhuma grita. */
const CLARO: ITheme = {
  background: "#f6f6f5",
  foreground: "#2a2a2a",
  cursor: "#1c1c1c",
  cursorAccent: "#f6f6f5",
  selectionBackground: "#d6dbe3",
  black: "#2a2a2a",
  red: "#b3372f",
  green: "#3b7a45",
  yellow: "#8c6414",
  blue: "#2f62a8",
  magenta: "#86479c",
  cyan: "#1f7680",
  white: "#6a6a6a",
  brightBlack: "#757575",
  brightRed: "#c2443b",
  brightGreen: "#2f7d3c",
  brightYellow: "#94690f",
  brightBlue: "#2a6bc4",
  brightMagenta: "#9550ad",
  brightCyan: "#157a86",
  brightWhite: "#1c1c1c",
};

const ESCURO: ITheme = {
  background: "#171717",
  foreground: "#dcdcdc",
  cursor: "#f2f2f2",
  cursorAccent: "#171717",
  selectionBackground: "#3a3f47",
  black: "#4a4a4a",
  red: "#e58078",
  green: "#8fbf96",
  yellow: "#d8b26a",
  blue: "#8ab0e6",
  magenta: "#c79ad8",
  cyan: "#7fc0c8",
  white: "#c8c8c8",
  brightBlack: "#8a8a8a",
  brightRed: "#f0968f",
  brightGreen: "#a5d1ab",
  brightYellow: "#e6c585",
  brightBlue: "#a5c4f0",
  brightMagenta: "#d7b1e5",
  brightCyan: "#9ad3da",
  brightWhite: "#f5f5f5",
};

export const coresDoTerminal = (escuro: boolean): ITheme => (escuro ? ESCURO : CLARO);
