import type { Hono } from "hono";
import {
  enderecoValido,
  type GatilhoEmail,
  limparSenhaDeApp,
  microsoft,
  sugerirEmail,
  validarEmail,
} from "../../compartilhado/email.ts";
import { ehServidorMicrosoft, PORTA_IMAP_TLS_PADRAO } from "../gatilhos/email-imap.ts";
import { type AmbienteDoEspaco, exigirPapel, pessoaDe } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

interface CorpoCriarConta {
  endereco?: string;
  senha?: string;
  servidor?: string;
  porta?: number;
  usuario?: string;
}

interface CorpoPrevia {
  pasta?: string;
  de?: string[] | string;
  assunto?: string;
  corpo?: string;
  comAnexo?: boolean;
}

function normalizarListaDe(valor: string[] | string | undefined): string[] | undefined {
  if (valor === undefined) return undefined;
  if (Array.isArray(valor)) return valor.filter((x): x is string => typeof x === "string").map((s) => s.trim()).filter(Boolean);
  if (typeof valor === "string") {
    return valor
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return undefined;
}

export function registrarContasEmail(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const gerente = deps.gerenteEmail;
  if (!gerente) return;
  const soAdmin = exigirPapel("admin");

  api.get("/contas-de-email", (c) => {
    return c.json(gerente.listarContas());
  });

  api.post("/contas-de-email", soAdmin, async (c) => {
    const corpo = (await lerCorpoJson(c.req.raw)) as CorpoCriarConta | null;
    if (!corpo || typeof corpo !== "object") {
      return c.json({ erro: "Pedido inválido." }, 400);
    }

    const endereco = typeof corpo.endereco === "string" ? corpo.endereco.trim().toLowerCase() : "";
    if (!endereco || !enderecoValido(endereco)) {
      return c.json({ erro: "Informe um endereço de e-mail válido." }, 400);
    }

    const sugestao = sugerirEmail(endereco);
    if (sugestao.bloqueado) {
      return c.json({ erro: microsoft }, 400);
    }

    const servidor = (typeof corpo.servidor === "string" && corpo.servidor.trim()
      ? corpo.servidor.trim()
      : sugestao.servidor
    ).toLowerCase();
    if (!servidor) {
      return c.json({ erro: "Informe o endereço do servidor IMAP." }, 400);
    }
    if (ehServidorMicrosoft(servidor)) {
      return c.json({ erro: microsoft }, 400);
    }

    const porta = corpo.porta !== undefined ? Number(corpo.porta) : PORTA_IMAP_TLS_PADRAO;
    if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
      return c.json({ erro: "Informe uma porta TLS válida, como 993." }, 400);
    }

    const usuario = (typeof corpo.usuario === "string" && corpo.usuario.trim()
      ? corpo.usuario.trim()
      : sugestao.usuario || endereco);
    const senha = typeof corpo.senha === "string" ? limparSenhaDeApp(servidor, corpo.senha) : "";
    if (!senha) {
      return c.json({ erro: "Digite a senha de aplicativo da conta." }, 400);
    }

    if (gerente.repo.buscarPorEndereco(endereco)) {
      return c.json({ erro: "Esta conta de e-mail já está ligada neste espaço." }, 409);
    }

    const teste = await gerente.testarCredenciais({ servidor, porta, usuario, senha });
    if (!teste.ok) {
      return c.json({ erro: teste.erro, tipoErro: teste.tipo }, 400);
    }

    const criada = gerente.repo.criar({
      endereco,
      servidor,
      porta,
      usuario,
      senha,
      criadaPor: pessoaDe(c)?.conta.id ?? null,
    });
    deps.barramento.emitir({ tipo: "contas_email" });
    return c.json(criada, 201);
  });

  api.patch("/contas-de-email/:id", soAdmin, async (c) => {
    const id = c.req.param("id");
    const atual = gerente.repo.obterCredenciaisInternas(id);
    if (!atual) return c.json({ erro: "Conta de e-mail não encontrada." }, 404);

    const corpo = (await lerCorpoJson(c.req.raw)) as CorpoCriarConta | null;
    if (!corpo || typeof corpo !== "object") return c.json({ erro: "Pedido inválido." }, 400);

    const servidor = typeof corpo.servidor === "string" && corpo.servidor.trim() ? corpo.servidor.trim().toLowerCase() : atual.servidor;
    const porta = corpo.porta !== undefined ? Number(corpo.porta) : atual.porta;
    const usuario = typeof corpo.usuario === "string" && corpo.usuario.trim() ? corpo.usuario.trim() : atual.usuario;
    const novaSenha = typeof corpo.senha === "string" ? limparSenhaDeApp(servidor, corpo.senha) : "";
    if (!novaSenha && (servidor !== atual.servidor || porta !== atual.porta)) {
      return c.json({ erro: "Para trocar o servidor ou a porta, digite a senha de aplicativo de novo." }, 400);
    }
    const senha = novaSenha || atual.senha;

    if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
      return c.json({ erro: "Informe uma porta TLS válida, como 993." }, 400);
    }

    const teste = await gerente.testarCredenciais({ servidor, porta, usuario, senha });
    if (!teste.ok) {
      return c.json({ erro: teste.erro, tipoErro: teste.tipo }, 400);
    }

    const atualizada = gerente.repo.atualizar(id, { servidor, porta, usuario, senha });
    if (!atualizada) return c.json({ erro: "Conta de e-mail não encontrada." }, 404);
    gerente.reconectarConta(id);
    deps.barramento.emitir({ tipo: "contas_email" });
    return c.json(atualizada);
  });

  api.post("/contas-de-email/:id/testar", soAdmin, async (c) => {
    const res = await gerente.testarConta(c.req.param("id"));
    if (!res.ok) return c.json({ ok: false, erro: res.erro }, res.status);
    return c.json({ ok: true, conta: res.conta });
  });

  api.get("/contas-de-email/:id/pastas", async (c) => {
    const res = await gerente.listarPastas(c.req.param("id"));
    if (!res.ok) return c.json({ erro: res.erro }, res.status);
    return c.json({ pastas: res.pastas });
  });

  api.post("/contas-de-email/:id/previa", async (c) => {
    const id = c.req.param("id");
    const corpo = (await lerCorpoJson(c.req.raw)) as CorpoPrevia | null;
    if (!corpo || typeof corpo !== "object") return c.json({ erro: "Pedido inválido." }, 400);

    const candidato: GatilhoEmail = {
      tipo: "email",
      contaId: id,
      pasta: typeof corpo.pasta === "string" && corpo.pasta.trim() ? corpo.pasta.trim() : "INBOX",
      de: normalizarListaDe(corpo.de),
      assunto: typeof corpo.assunto === "string" ? corpo.assunto : undefined,
      corpo: typeof corpo.corpo === "string" ? corpo.corpo : undefined,
      comAnexo: corpo.comAnexo === true,
    };

    const validado = validarEmail(candidato, gerente.listarContas());
    if (!validado.ok) return c.json({ erro: validado.erro }, 400);

    const res = await gerente.verPrevia(id, validado.normalizado);
    if (!res.ok) return c.json({ erro: res.erro }, res.status);
    return c.json({ emails: res.emails, totalAnalisado: res.totalAnalisado });
  });

  api.delete("/contas-de-email/:id", soAdmin, (c) => {
    const res = gerente.desligarConta(c.req.param("id"));
    if (!res.ok) return c.json({ erro: "Conta de e-mail não encontrada." }, 404);
    return c.json({ ok: true, rotinasPausadas: res.rotinasPausadas });
  });
}
