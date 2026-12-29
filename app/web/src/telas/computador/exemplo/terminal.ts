import type { OpcoesDoTerminal, SessaoDoTerminal } from "../api";
import { criarDisco } from "./disco";

const PONTO = "\x1b[34mbot\x1b[0m  ~  › ";
const JA_ESTAVA = [
  `${PONTO}ls`,
  "\x1b[34mDownloads\x1b[0m             \x1b[34mnotas-fiscais\x1b[0m\r\n\x1b[34mpara-revisar\x1b[0m          \x1b[34mrelatorios\x1b[0m",
  "o-que-conferir.txt    vendas-novembro-2026.xlsx\r\nsomar_por_regiao.py   vendas-novembro.csv",
  "",
  `${PONTO}python3 somar_por_regiao.py`,
  "Sudeste        R$    62.582,00",
  "Sul            R$    47.547,20",
  "Nordeste       R$    26.235,00",
  "Centro-Oeste   R$    11.774,00",
  "Norte          R$     3.045,80",
  "",
  `${PONTO}git clone https://exemplo.com.br/aurora/relatorios.git`,
  "Cloning into 'relatorios'...",
  "\x1b[31mfatal:\x1b[0m destination path 'relatorios' already exists and is not an empty directory.",
  "",
  `${PONTO}pip install openpyxl | tail -1`,
  "\x1b[32mSuccessfully installed\x1b[0m et-xmlfile-2.0.0 openpyxl-3.1.5",
  "",
];

/** Terminal de mentira: responde a meia dúzia de comandos, o bastante para sentir a letra, as cores e a seleção. */
export function abrirTerminalDeExemplo({ aoReceber, aoAbrir, aoFechar }: OpcoesDoTerminal): SessaoDoTerminal {
  let linha = "";
  let fechado = false;
  const responder = (comando: string): string => {
    const [nome, ...resto] = comando.trim().split(/\s+/);
    if (!nome) return "";
    if (nome === "ls") return criarDisco().filter((a) => !a.caminho.includes("/")).map((a) => (a.tipo === "pasta" ? `\x1b[34m${a.nome}\x1b[0m` : a.nome)).join("\r\n");
    if (nome === "pwd") return "/trabalho";
    if (nome === "date") return new Date().toLocaleString("pt-BR");
    if (nome === "echo") return resto.join(" ");
    if (nome === "cat") return criarDisco().find((a) => a.caminho === resto[0])?.conteudo?.replace(/\n/g, "\r\n") ?? `cat: ${resto[0] ?? ""}: arquivo não encontrado`;
    return `${nome}: comando não encontrado`;
  };
  const vez = window.setTimeout(() => {
    aoAbrir();
    aoReceber(JA_ESTAVA.join("\r\n") + `\r\n${PONTO}`);
  }, 120);

  return {
    enviar: (texto) => {
      for (const c of texto) {
        if (c === "\r") {
          if (linha.trim() === "exit") {
            fechado = true;
            aoFechar(true);
            return;
          }
          const saida = linha.trim() === "clear" ? "\x1b[2J\x1b[H" : responder(linha);
          aoReceber(`\r\n${saida}${saida && !saida.startsWith("\x1b[2J") ? "\r\n" : ""}${PONTO}`);
          linha = "";
        } else if (c === "\x7f") {
          if (!linha) continue;
          linha = linha.slice(0, -1);
          aoReceber("\b \b");
        } else if (c === "\x03") {
          linha = "";
          aoReceber(`^C\r\n${PONTO}`);
        } else if (c >= " " && !fechado) {
          linha += c;
          aoReceber(c);
        }
      }
    },
    mudarTamanho: () => {},
    fechar: () => window.clearTimeout(vez),
  };
}
