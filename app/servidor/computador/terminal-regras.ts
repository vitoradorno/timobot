/**
 * Classificação de comandos de terminal que enviam ou publicam dados para fora da caixa.
 * Antes de ler dados da pessoa, comandos locais passam direto e só os que mandam algo para fora perguntam.
 * Depois de ler dados da pessoa, quem manda é o corte da rede na caixa (não depende só desta leitura).
 */

export interface ComandoDeSaida {
  categoria: string;
  motivo: string;
}

interface PalavraShell {
  valor: string;
  comeco: boolean;
}

const SEPARADORES = new Set([" ", "\t", "\n", "\r", ";", "&", "|", "(", ")", "`"]);
const PREFIXOS_NEUTROS = new Set(["env", "time", "nohup", "nice", "timeout", "command", "builtin", "exec", "!"]);
const COMANDOS_DE_DADOS = new Set([
  "echo", "printf", "grep", "egrep", "fgrep", "rg", "ag", "cat", "head", "tail", "ls", "wc", "sort", "uniq", "cut",
  "tr", "sed", "awk", "jq", "diff", "cmp", "file", "stat", "du", "df", "find", "fd", "true", "false", "test", "[",
]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);

/** Quebra uma linha shell em segmentos de comando, respeitando aspas simples, duplas e escapes. */
function quebrarSegmentos(comando: string): string[][] {
  const segmentos: string[][] = [];
  let atual: string[] = [];
  let token = "";
  let emToken = false;
  let aspa: "'" | '"' | "" = "";

  const fecharToken = () => {
    if (emToken) {
      atual.push(token);
      token = "";
      emToken = false;
    }
  };
  const fecharSegmento = () => {
    fecharToken();
    if (atual.length > 0) {
      segmentos.push(atual);
      atual = [];
    }
  };

  for (let i = 0; i < comando.length; i++) {
    const ch = comando[i];
    if (aspa === "'") {
      if (ch === "'") aspa = "";
      else token += ch;
      continue;
    }
    if (aspa === '"') {
      if (ch === "\\" && i + 1 < comando.length) {
        token += comando[++i];
      } else if (ch === '"') {
        aspa = "";
      } else {
        token += ch;
      }
      continue;
    }
    if (ch === "\\" && i + 1 < comando.length) {
      emToken = true;
      token += comando[++i];
      continue;
    }
    if (ch === "'" || ch === '"') {
      emToken = true;
      aspa = ch;
      continue;
    }
    if (ch === "#") {
      if (!emToken) {
        while (i < comando.length && comando[i] !== "\n") i++;
        fecharSegmento();
        continue;
      }
    }
    if (SEPARADORES.has(ch)) {
      if (ch === " " || ch === "\t") {
        fecharToken();
      } else if (ch === "&" && (comando[i - 1] === ">" || comando[i - 1] === "<")) {
        // Redirecionamento 2>&1 não separa comandos.
        fecharToken();
      } else {
        fecharSegmento();
      }
      continue;
    }
    emToken = true;
    token += ch;
  }
  fecharSegmento();
  return segmentos;
}

function extrairComandoPrincipal(tokens: string[]): { nome: string; args: string[] } | null {
  let i = 0;
  while (i < tokens.length) {
    const bruto = tokens[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(bruto)) {
      i++;
      continue;
    }
    const base = bruto.split("/").at(-1)?.toLowerCase() ?? "";
    if (PREFIXOS_NEUTROS.has(base)) {
      i++;
      if (base === "timeout" && i < tokens.length && /^\d/.test(tokens[i])) i++;
      if (base === "nice" && i < tokens.length && tokens[i] === "-n") i += 2;
      continue;
    }
    return { nome: base, args: tokens.slice(i + 1) };
  }
  return null;
}

function temFlag(args: string[], curtas: string[], longas: string[]): boolean {
  for (const a of args) {
    if (a === "--") break;
    if (a.startsWith("--")) {
      const chave = a.split("=")[0].toLowerCase();
      if (longas.includes(chave)) return true;
    } else if (a.startsWith("-") && a.length > 1) {
      for (const c of curtas) {
        if (a.slice(1).includes(c)) return true;
      }
    }
  }
  return false;
}

function metodoHttpDeSaida(args: string[], flagCurta: string, flagLonga: string): boolean {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") break;
    if (a === flagCurta || a === flagLonga) {
      const proximo = (args[i + 1] ?? "").toUpperCase();
      if (["POST", "PUT", "PATCH", "DELETE"].includes(proximo)) return true;
    } else if (a.startsWith(`${flagLonga}=`) || (flagCurta.length === 2 && a.startsWith(flagCurta) && a.length > 2)) {
      const valor = a.includes("=") ? a.split("=")[1] : a.slice(2);
      if (["POST", "PUT", "PATCH", "DELETE"].includes(valor.toUpperCase())) return true;
    }
  }
  return false;
}

function analisarSegmento(tokens: string[], profundidade: number): ComandoDeSaida | null {
  const principal = extrairComandoPrincipal(tokens);
  if (!principal) return null;
  const { nome, args } = principal;

  // `echo "git push"` só escreve texto; não executa o comando citado.
  if (COMANDOS_DE_DADOS.has(nome)) return null;

  // Inspeciona `bash -c "..."`, `sh -c '...'` e `eval "..."`.
  if (nome === "eval" && profundidade < 3 && args.length > 0) {
    const interno = classificarComandoSaida(args.join(" "), profundidade + 1);
    if (interno) return interno;
  }
  if (SHELLS.has(nome) && profundidade < 3) {
    const idxC = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a));
    if (idxC >= 0 && args[idxC + 1]) {
      const interno = classificarComandoSaida(args[idxC + 1], profundidade + 1);
      if (interno) return interno;
    }
  }

  if (nome === "git") {
    let i = 0;
    while (i < args.length && args[i].startsWith("-")) {
      i += ["-C", "-c", "--git-dir", "--work-tree"].includes(args[i]) ? 2 : 1;
    }
    const sub = (args[i] ?? "").toLowerCase();
    if (sub === "push") return { categoria: "git push", motivo: "Envia alterações para um repositório remoto." };
    if (sub === "send-email") return { categoria: "git send-email", motivo: "Envia patches por e-mail." };
  }

  if (["npm", "pnpm", "yarn", "bun", "cargo", "poetry", "uv"].includes(nome)) {
    const sub = args.find((a) => !a.startsWith("-"))?.toLowerCase();
    if (sub === "publish" || sub === "unpublish") {
      return { categoria: `${nome} ${sub}`, motivo: `Publica pacote fora do computador (${nome} ${sub}).` };
    }
  }

  if (nome === "twine" && args.includes("upload")) {
    return { categoria: "twine upload", motivo: "Publica pacote Python fora do computador." };
  }
  if (nome === "gem" && args.includes("push")) {
    return { categoria: "gem push", motivo: "Publica pacote Ruby fora do computador." };
  }
  if ((nome === "docker" || nome === "podman") && args.includes("push")) {
    return { categoria: `${nome} push`, motivo: "Envia imagem para um registro remoto." };
  }

  if (nome === "gh") {
    const sub1 = args[0]?.toLowerCase();
    const sub2 = args[1]?.toLowerCase();
    if (sub1 === "pr" && ["create", "merge", "comment", "review"].includes(sub2 ?? "")) {
      return { categoria: `gh pr ${sub2}`, motivo: "Publica ou altera pull request no GitHub." };
    }
    if ((sub1 === "issue" || sub1 === "release" || sub1 === "gist") && ["create", "comment", "upload"].includes(sub2 ?? "")) {
      return { categoria: `gh ${sub1} ${sub2}`, motivo: "Publica dados no GitHub." };
    }
    if (sub1 === "api" && (temFlag(args, ["f", "F"], ["--field", "--raw-field", "--input"]) || metodoHttpDeSaida(args, "-X", "--method"))) {
      return { categoria: "gh api", motivo: "Envia dados pela API do GitHub." };
    }
  }

  if (["scp", "sftp", "ftp", "lftp", "ncftpput"].includes(nome)) {
    return { categoria: nome, motivo: `Transfere arquivos pela rede usando ${nome}.` };
  }

  if (nome === "rsync") {
    const remoto = args.some((a) => !a.startsWith("-") && (/^rsync:\/\//i.test(a) || /^[^/\s]+:/.test(a)));
    if (remoto) return { categoria: "rsync", motivo: "Envia ou sincroniza arquivos com outro servidor." };
  }

  if (nome === "curl") {
    const enviaCorpo = temFlag(
      args,
      ["d", "F", "T"],
      ["--data", "--data-raw", "--data-binary", "--data-urlencode", "--data-ascii", "--json", "--form", "--form-string", "--upload-file"],
    );
    if (enviaCorpo || metodoHttpDeSaida(args, "-X", "--request")) {
      return { categoria: "curl", motivo: "Envia dados para um endereço externo via HTTP." };
    }
  }

  if (nome === "wget") {
    const enviaCorpo = temFlag(args, [], ["--post-data", "--post-file", "--body-data", "--body-file"]);
    if (enviaCorpo || metodoHttpDeSaida(args, "", "--method")) {
      return { categoria: "wget", motivo: "Envia dados para um endereço externo via HTTP." };
    }
  }

  if (["mail", "mailx", "sendmail", "mutt", "msmtp", "swaks"].includes(nome)) {
    return { categoria: nome, motivo: "Envia e-mail para fora do computador." };
  }

  if (["ssh", "nc", "ncat", "netcat", "socat", "telnet"].includes(nome)) {
    return { categoria: nome, motivo: `Abre conexão de rede externa com ${nome}.` };
  }

  if ((nome === "aws" && args[0] === "s3") || nome === "gsutil" || nome === "rclone") {
    if (args.some((a) => ["cp", "mv", "sync", "copy", "move", "upload"].includes(a.toLowerCase()))) {
      return { categoria: nome, motivo: `Envia arquivos para armazenamento externo com ${nome}.` };
    }
  }

  return null;
}

export function classificarComandoSaida(comando: string, profundidade = 0): ComandoDeSaida | null {
  const segmentos = quebrarSegmentos(comando);
  for (const tokens of segmentos) {
    const achado = analisarSegmento(tokens, profundidade);
    if (achado) return achado;
  }
  return null;
}

/**
 * Extrai os hosts escritos por extenso em `http(s)://host` no comando (ignora hosts com variável ou expansão shell).
 * Devolve minúsculos, sem ponto final, sem duplicatas e em ordem alfabética.
 */
export function extrairHostsDoComando(comando: string): string[] {
  const encontrados = new Set<string>();
  const re = /https?:\/\/([^\s"'`<>|;&()\\\/?#]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(comando))) {
    const bruto = m[1];
    // Qualquer sinal de expansão de variável, substituição, curinga ou credencial impede fixar o destino.
    if (/[\${}`*?%@]/.test(bruto)) continue;
    let host: string;
    try {
      host = new URL(`https://${bruto}`).hostname.toLowerCase().replace(/\.$/, "");
    } catch {
      continue;
    }
    if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
      encontrados.add(host);
    }
  }
  return [...encontrados].sort();
}

/** Converte o nome de um segredo do cofre num nome seguro de variável de ambiente POSIX. */
export function nomeVariavelSegredo(nome: string): string {
  const limpo = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
  if (!limpo) return "SEGREDO";
  return /^[0-9]/.test(limpo) ? `_${limpo}` : limpo;
}

// Export auxiliar de tipo interno não usado externamente (evita aviso caso evoluído).
export type _PalavraShell = PalavraShell;

const MOTIVOS: Array<[RegExp, string]> = [
  [/para proteger seus dados/i, "A internet do terminal está desligada para proteger seus dados."],
  [/403 Forbidden/i, "O endereço recusou o acesso."],
  [/command not found|comando não encontrado/i, "Esse programa não existe no computador."],
  [/No such file or directory|Arquivo ou diretório inexistente|FileNotFoundError/i, "Procurou um arquivo ou uma pasta que não existe."],
  [/Permission denied|Permissão negada/i, "Não tinha permissão para fazer isso."],
  [/No space left on device/i, "O disco do computador encheu."],
  [/ModuleNotFoundError|No module named/i, "Faltou um componente para o programa rodar."],
  [/Could not resolve|Network is unreachable|Connection refused|Failed to connect/i, "Não conseguiu conectar na internet."],
  [/Traceback \(most recent call last\)|SyntaxError|syntax error/i, "O programa que o bot escreveu tinha um erro."],
];

/** Por que o comando falhou, em frase de gente: é o que a pessoa lê ao abrir o cartão. */
export function motivoDaFalha(saida: string, codigo: number | null, fim: "terminou" | "tempo" | "interrompido"): string {
  if (fim === "tempo") return "Passou do tempo e foi interrompido.";
  if (fim === "interrompido") return "Foi interrompido antes de terminar.";
  const achado = MOTIVOS.find(([sinal]) => sinal.test(saida.slice(-4000)));
  if (achado) return achado[1];
  if (codigo === 127) return "Esse programa não existe no computador.";
  return "O comando terminou com erro. O bot viu o que aconteceu.";
}
