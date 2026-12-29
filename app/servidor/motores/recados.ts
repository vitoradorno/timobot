import fs from "node:fs";
import { abrirArquivoBotParaLeitura, caminhoNaPastaDoBot } from "../computador/arquivos.ts";
import type { PedidoRodada, Recado } from "./tipos.ts";

export type RecadoPronto = Recado & { imagens: { mime: string; dadosBase64: string }[] };

function preparar(pasta: string, recado: Recado): RecadoPronto {
  const imagens: RecadoPronto["imagens"] = [];
  const anexos = recado.anexos.map(bruto => {
    const caminho = caminhoNaPastaDoBot(pasta, bruto);
    const { fd, tamanho, mime } = abrirArquivoBotParaLeitura(pasta, caminho);
    try {
      if (/^image\/(png|jpeg|gif|webp)$/.test(mime)) {
        if (!tamanho || tamanho > 10 * 1024 * 1024) throw new Error("Imagem fora do limite.");
        imagens.push({ mime, dadosBase64: fs.readFileSync(fd).toString("base64") });
      }
    } finally {
      fs.closeSync(fd);
    }
    return caminho;
  });
  let texto = recado.texto;
  for (const caminho of anexos) if (!texto.includes(caminho)) texto += "\n[Anexo: " + caminho + "]";
  return { id: recado.id, texto, anexos, imagens };
}

type Receber = (recado: RecadoPronto) => boolean | Promise<boolean>;

export class Recados {
  private readonly ativas = new Map<string, (r: Recado) => Promise<boolean>>();

  abrir(p: PedidoRodada, receber: Receber) {
    const aceitos = new Map<string, Promise<boolean>>();
    const enviar = (r: Recado) => {
      if (p.sinal.aborted || (!r.texto.trim() && !r.anexos.length)) return Promise.resolve(false);
      const anterior = aceitos.get(r.id);
      if (anterior) return anterior;
      try {
        const resposta = Promise.resolve(receber(preparar(p.pasta, r)));
        aceitos.set(r.id, resposta);
        return resposta;
      } catch {
        return Promise.resolve(false);
      }
    };
    this.ativas.set(p.rodadaId, enviar);
    return () => {
      if (this.ativas.get(p.rodadaId) === enviar) this.ativas.delete(p.rodadaId);
    };
  }

  orientar = (id: string, r: Recado) => this.ativas.get(id)?.(r) ?? Promise.resolve(false);
}
