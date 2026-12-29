/**
 * Divide uma resposta em Markdown em balões de conversa.
 * Regra: cada parágrafo curto vira um balão; listas, tabelas e blocos de código
 * ficam grudados no parágrafo que os apresenta.
 */

function ehBlocoEstruturado(bloco: string): boolean {
  const linhas = bloco.trim().split("\n");
  if (linhas.length === 0) return false;
  const primeira = linhas[0].trim();

  // Bloco de código cercado (``` ou ~~~)
  if (primeira.startsWith("```") || primeira.startsWith("~~~")) return true;

  // Lista com marcador ou numerada
  if (/^([-*+]|\d+[.)])\s+/.test(primeira)) return true;

  // Tabela Markdown (linha com | seguida de separador |---|)
  if (
    linhas.length >= 2 &&
    linhas[0].includes("|") &&
    /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(linhas[1])
  ) {
    return true;
  }

  // Citação em bloco
  if (primeira.startsWith(">")) return true;

  return false;
}

function quebrarEmBlocos(texto: string): string[] {
  // A pesquisa do Claude Code manda fechar com "Sources:", em inglês.
  const linhas = texto.replace(/\r\n/g, "\n").replace(/^([\s#*_]*)Sources:/gm, "$1Fontes:").split("\n");
  const blocos: string[] = [];
  let atual: string[] = [];
  let cerca: string | null = null;

  for (const linha of linhas) {
    const aparada = linha.trim();

    if (cerca) {
      atual.push(linha);
      if (aparada.startsWith(cerca)) {
        cerca = null;
      }
      continue;
    }

    const matchCerca = aparada.match(/^(`{3,}|~{3,})/);
    if (matchCerca) {
      cerca = matchCerca[1].slice(0, 3);
      atual.push(linha);
      continue;
    }

    if (aparada === "") {
      if (atual.length > 0) {
        blocos.push(atual.join("\n").trimEnd());
        atual = [];
      }
      continue;
    }

    atual.push(linha);
  }

  if (atual.length > 0) {
    blocos.push(atual.join("\n").trimEnd());
  }

  return blocos.filter((b) => b.trim().length > 0);
}

export function dividirEmBaloes(texto: string): string[] {
  const limpo = texto.trim();
  if (!limpo) return [];

  const blocos = quebrarEmBlocos(limpo);
  if (blocos.length <= 1) return blocos;

  const baloes: string[] = [];

  for (const bloco of blocos) {
    if (baloes.length === 0) {
      baloes.push(bloco);
      continue;
    }

    const anterior = baloes[baloes.length - 1];
    const anteriorEhTitulo = /^#{1,6}\s+/.test(anterior.trim()) && !anterior.includes("\n");
    const anteriorApresenta = anterior.trimEnd().endsWith(":");

    if (ehBlocoEstruturado(bloco) || anteriorEhTitulo || (anteriorApresenta && bloco.length < 600)) {
      baloes[baloes.length - 1] = `${anterior}\n\n${bloco}`;
    } else {
      baloes.push(bloco);
    }
  }

  return baloes;
}
