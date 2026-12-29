/** Como o que está aberto na conversa vira parâmetro de endereço, e volta. Puro, para dar para testar. */

interface Aberto {
  conversaId: string | null;
  paginaBot: string | null;
  aba: "configuracoes" | "conhecimento";
  item: string | null;
  mensagem: string | null;
}

export function dentroDe({ conversaId, paginaBot, aba, item, mensagem }: Aberto): string {
  // A mesma ordem de `dentroDaConversa`, em estado/rota.ts.
  const p = new URLSearchParams();
  if (item) p.set("item", item);
  else if (paginaBot) {
    p.set("pagina", aba);
    if (paginaBot !== conversaId) p.set("bot", paginaBot);
  } else if (mensagem) p.set("m", mensagem);
  return p.toString();
}

export function lerDentro(dentro: string | undefined) {
  const p = new URLSearchParams(dentro ?? "");
  const pagina = p.get("pagina");
  return {
    mensagem: p.get("m"),
    item: p.get("item"),
    pagina: pagina === "configuracoes" || pagina === "conhecimento" ? pagina : null,
    bot: p.get("bot"),
  } as const;
}
