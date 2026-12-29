// Adaptado de OpenMausBot (Apache-2.0): server/drivers/claude.ts, steer e retenção de result
import { randomUUID } from "node:crypto";
import type { Writable } from "node:stream";
import type { Recados } from "./recados.ts";
import type { EventoMotor, PedidoRodada } from "./tipos.ts";

export function ouvirClaude(p: PedidoRodada, recados: Recados, entrada: Writable,
  emitir: (ev: EventoMotor) => void, concluir: (descartar: boolean) => void) {
  const pendentes = new Map<string, string>();
  let prazo: NodeJS.Timeout | undefined;
  const uso = { entrada: 0, saida: 0, cache: 0, custoUsd: 0 };
  const fechar = recados.abrir(p, r => {
    if (!entrada.writable) return false;
    const uuid = randomUUID();
    const content = [{ type: "text", text: r.texto }, ...r.imagens.map(i => ({
      type: "image", source: { type: "base64", media_type: i.mime, data: i.dadosBase64 },
    }))];
    const linha = JSON.stringify({ type: "user", uuid, message: { role: "user", content } });
    pendentes.set(uuid, r.id);
    return new Promise<boolean>(resolve => {
      entrada.write(linha + "\n", erro => {
        if (erro) pendentes.delete(uuid);
        resolve(!erro);
      });
    });
  });
  function limpar() {
    fechar();
    clearTimeout(prazo);
  }
  function terminar(descartar: boolean) {
    limpar();
    if (Object.values(uso).some(Boolean)) emitir({ tipo: "uso", uso });
    concluir(descartar);
  }
  return {
    limpar,
    eco(uuid: unknown) {
      if (typeof uuid !== "string" || p.sinal.aborted) return;
      const id = pendentes.get(uuid);
      if (!id) return;
      pendentes.delete(uuid);
      clearTimeout(prazo);
      emitir({ tipo: "recado", id });
    },
    resultado(obj: Record<string, unknown>, custo: number) {
      const dados = obj.usage as Record<string, number> | undefined;
      uso.entrada += dados?.input_tokens ?? 0;
      uso.saida += dados?.output_tokens ?? 0;
      uso.cache += (dados?.cache_read_input_tokens ?? 0) + (dados?.cache_creation_input_tokens ?? 0);
      uso.custoUsd += custo;
      clearTimeout(prazo);
      const falta = pendentes.size > 0 || Number(obj.queued_turn_count) > 0;
      if (falta && !p.sinal.aborted && !obj.is_error) {
        // Uma continuação atrasada não pode usar o endereço MCP da próxima rodada.
        prazo = setTimeout(() => terminar(true), 1500);
      } else terminar(falta);
    },
  };
}
