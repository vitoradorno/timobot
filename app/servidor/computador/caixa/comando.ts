import { StringDecoder } from "node:string_decoder";
import { stripVTControlCharacters } from "node:util";
import type { Canal } from "./canal.ts";
import type { PedidoDeComando, ResultadoDeComando } from "./tipos.ts";

const METADE = 32768;

export async function executar(canal: Canal, p: PedidoDeComando): Promise<ResultadoDeComando> {
  const inicio = Date.now();
  const segredos = Object.values(p.ambiente ?? {}).filter(Boolean).sort((a, b) => b.length - a.length);
  const margem = segredos[0]?.length ?? 0;
  const leitor = new StringDecoder("utf8");
  let inicioSaida = "", fimSaida = "", pendente = "", total = 0;
  function emitir(texto: string, fim = false) {
    pendente += texto;
    if (!fim && pendente.length <= margem) return;
    // Guarda o início de um escape incompleto e qualquer segredo dividido entre duas leituras.
    let limite = fim ? pendente.length : pendente.length - margem;
    const escape = pendente.lastIndexOf("\x1b");
    if (!fim && escape >= 0 && pendente.length - escape < 1024 && /^\x1b(?:\[[\d;?]*)?$/.test(pendente.slice(escape))) {
      limite = Math.min(limite, escape);
    }
    for (const segredo of segredos) {
      const i = pendente.lastIndexOf(segredo, limite - 1);
      if (i >= 0 && i < limite && i + segredo.length > limite) limite = i;
    }
    let limpo = stripVTControlCharacters(pendente.slice(0, limite));
    pendente = pendente.slice(limite);
    for (const segredo of segredos) limpo = limpo.replaceAll(segredo, "••••");
    if (!limpo) return;
    total += limpo.length;
    const resto = METADE - inicioSaida.length;
    inicioSaida += limpo.slice(0, resto);
    fimSaida = (fimSaida + limpo.slice(resto)).slice(-METADE);
    p.aoSair?.(limpo);
  }
  let motivo: ResultadoDeComando["motivo"] = "interrompido";
  let codigo: number | null = null, duracaoMs = 0;
  if (!p.sinal?.aborted) {
    const fluxo = canal.abrir({ tipo: "pedido" });
    const cancelar = () => fluxo.destroy(new Error("Comando interrompido."));
    p.sinal?.addEventListener("abort", cancelar, { once: true });
    const { comando, pasta, limiteMs, ambiente } = p;
    fluxo.end(JSON.stringify({ tipo: "comando", comando, pasta, limiteMs, ambiente }));
    let final: Buffer = Buffer.alloc(0);
    try {
      for await (const dados of fluxo) {
        const parte = Buffer.concat([final, dados]);
        const n = Math.max(0, parte.length - 12);
        emitir(leitor.write(parte.subarray(0, n)));
        final = parte.subarray(n);
      }
      if (final.length !== 12) throw new Error("O computador desligou durante o comando. Tente de novo.");
      motivo = final.readInt32BE(4) ? "tempo" : "terminou";
      if (motivo === "terminou") codigo = final.readInt32BE();
      duracaoMs = final.readUInt32BE(8);
    } catch (erro) {
      if (!p.sinal?.aborted) throw erro;
    } finally {
      p.sinal?.removeEventListener("abort", cancelar);
    }
  }
  emitir(leitor.end(), true);
  const cortada = total > METADE * 2;
  const saida = inicioSaida + (cortada ? "\n[…]\n" : "") + fimSaida;
  return { codigo, motivo, saida, cortada, duracaoMs: motivo === "interrompido" ? Date.now() - inicio : duracaoMs };
}
