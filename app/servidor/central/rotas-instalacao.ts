// Endereço próprio e cópias de segurança: só quem administra a instalação. Contrato em `compartilhado/instalacao.ts`.
import type { Context, Hono } from "hono";
import type { EstadoDasCopias, EstadoDoEndereco, ModoDoEndereco } from "../../compartilhado/instalacao.ts";
import { registrarRotasDaVersao } from "../rotas/instalacao.ts";
import type { AmbienteDaCentral } from "./app.ts";
import type { Central, Dentro } from "./central.ts";
import { ErroDaCentral } from "./comum.ts";
import { listarCopias, pastaDasCopias } from "./copias.ts";
import { ErroDeEndereco } from "./dominio.ts";

type Contexto = Context<AmbienteDaCentral>;

export function registrarRotasDaInstalacao(
  app: Hono<AmbienteDaCentral>,
  central: Central,
  daInstalacao: (c: Contexto) => Dentro,
  lerCorpo: (c: Contexto) => Promise<Record<string, unknown>>,
): void {
  registrarRotasDaVersao(app, central, daInstalacao, lerCorpo);
  const estado = (): EstadoDoEndereco => ({
    ...central.dominio.estado(),
    conferencia: {
      contas: central.contas.quantas(),
      copiaAutomatica: true,
      ultimaCopia: central.copias.ultima(),
    },
  });
  const recusar = (erro: unknown) => (erro instanceof ErroDeEndereco ? new ErroDaCentral(409, erro.message) : erro);

  app.get("/instalacao/endereco", (c) => {
    daInstalacao(c);
    return c.json(estado());
  });
  app.put("/instalacao/endereco", async (c) => {
    const quem = daInstalacao(c);
    const corpo = await lerCorpo(c);
    const modo: ModoDoEndereco = corpo.modo === "tunel" ? "tunel" : "direto";
    try {
      central.dominio.pedir({ dominio: String(corpo.dominio ?? ""), modo, codigo: typeof corpo.codigo === "string" ? corpo.codigo : undefined });
    } catch (erro) {
      throw recusar(erro);
    }
    central.auditoria.registrar(`pediu para abrir o Timobot em ${estado().dominio}`, { contaId: quem.conta.id });
    return c.json(estado(), 202);
  });
  app.post("/instalacao/endereco/conferir", (c) => {
    daInstalacao(c);
    void central.dominio.conferir();
    return c.json(estado(), 202);
  });
  app.post("/instalacao/endereco/desistir", async (c) => {
    daInstalacao(c);
    try {
      await central.dominio.desistir();
    } catch (erro) {
      throw recusar(erro);
    }
    return c.json(estado());
  });
  app.delete("/instalacao/endereco", async (c) => {
    const quem = daInstalacao(c);
    try {
      await central.dominio.remover();
    } catch (erro) {
      throw recusar(erro);
    }
    central.auditoria.registrar("desligou o endereço próprio", { contaId: quem.conta.id });
    return c.json(estado());
  });

  const copias = (): EstadoDasCopias => ({
    copias: listarCopias(central.config.pastaDados),
    pasta: pastaDasCopias(central.config.pastaDados),
    erro: central.copias.ultimoErro,
  });
  app.get("/instalacao/copias", (c) => {
    daInstalacao(c);
    return c.json(copias());
  });
  app.post("/instalacao/copias", async (c) => {
    const quem = daInstalacao(c);
    try {
      await central.copias.copiar("manual");
    } catch (erro) {
      throw new ErroDaCentral(409, erro instanceof Error ? erro.message : "A cópia não saiu.");
    }
    central.auditoria.registrar("fez uma cópia de segurança", { contaId: quem.conta.id });
    return c.json(copias(), 201);
  });
}
