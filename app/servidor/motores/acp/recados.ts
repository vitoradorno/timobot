// Adaptado de OpenMausBot (Apache-2.0): server/drivers/antigravity-acp.ts e server/drivers/acp/steer.ts
import type { Recados } from "../recados.ts";
import type { PedidoRodada } from "../tipos.ts";

export function aceitaRecados(info: unknown) {
  const { name, version } = (info ?? {}) as { name?: unknown; version?: unknown };
  if (name !== "Antigravity ACP Server" || typeof version !== "string") return false;
  const versao = /^v?(\d+)\.(\d+)\.(\d+)(?:\+\S+)?$/.exec(version.trim());
  return !!versao && (+versao[1] > 1 || (+versao[1] === 1 && +versao[2] >= 5));
}

type Resposta = Record<string, unknown>;

export async function aguardarPrompts(
  pedido: PedidoRodada, recados: Recados, primeiro: Promise<Resposta>, imagem: boolean,
  enviar: (blocos: Resposta[]) => Promise<Resposta>, confirmar: (id: string) => void,
) {
  const pendentes = new Set<Promise<void>>();
  let resposta: Resposta = {};
  let falha: unknown;
  let aberto = true;
  let ultimo = 0;
  const acompanhar = (promessa: Promise<Resposta>, id?: string) => {
    const ordem = ++ultimo;
    const fim = promessa.then(r => {
      if (ordem === ultimo) resposta = r;
      if (r.stopReason === "cancelled") return;
      if (id && !pedido.sinal.aborted) confirmar(id);
    }).catch(erro => { falha ??= erro; }).finally(() => {
      pendentes.delete(fim);
      if (!pendentes.size) aberto = false;
    });
    pendentes.add(fim);
  };
  acompanhar(primeiro);
  const fechar = recados.abrir(pedido, r => {
    if (!aberto || falha || (!imagem && r.imagens.length)) return false;
    acompanhar(enviar([{ type: "text", text: r.texto },
      ...r.imagens.map(i => ({ type: "image", mimeType: i.mime, data: i.dadosBase64 }))]), r.id);
    return true;
  });
  try {
    while (pendentes.size) await Promise.all(pendentes);
    if (falha) throw falha;
    return resposta;
  } finally {
    fechar();
  }
}
