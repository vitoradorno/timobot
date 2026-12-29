import http from "node:http";

/** Loja de mentira que os testes abrem no navegador do bot: vitrine, login, cadastro, contato, carrinho e página lenta. */
export interface LojaDeTeste {
  /** host:porta, do jeito que aparece nos cartões */
  site: string;
  url: string;
  conta: { usuario: string; senha: string };
  /** o que chegou de verdade no servidor da loja, na ordem */
  recebidos: string[];
  fechar(): Promise<void>;
}

const ESTILO = `
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #1f2430; background: #f6f3ee; }
  header { display: flex; gap: 28px; align-items: center; padding: 18px 48px; background: #23395d; color: #fff; }
  header b { font-size: 20px; margin-right: auto; }
  header a { color: #dbe4f3; text-decoration: none; }
  main { max-width: 980px; margin: 0 auto; padding: 36px 24px; }
  h1 { margin: 0 0 20px; font-size: 30px; }
  .vitrine { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
  .produto, .caixa { background: #fff; border-radius: 12px; padding: 20px; }
  .produto i { display: block; height: 130px; border-radius: 8px; margin-bottom: 14px; }
  .caixa { max-width: 440px; margin: 0 auto; }
  label { display: block; margin: 0 0 14px; font-weight: 600; font-size: 14px; }
  input, textarea { display: block; width: 100%; margin-top: 6px; padding: 10px 12px; font: inherit; border: 1px solid #c9ced8; border-radius: 8px; }
  button, .botao { display: inline-block; padding: 11px 20px; border: 0; border-radius: 8px; background: #c8553d; color: #fff; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
  .leve { background: #e7e9ee; color: #1f2430; }
  .erro { padding: 10px 14px; border-radius: 8px; background: #fbe4e0; color: #9b2c17; }`;

function pagina(titulo: string, corpo: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${titulo}</title><style>${ESTILO}</style></head><body>
    <header><b>Papelaria Aurora</b><a href="/">Vitrine</a><a href="/contato">Contato</a><a href="/carrinho">Carrinho</a><a href="/entrar">Minha conta</a></header>
    <main>${corpo}</main></body></html>`;
}

function escapar(texto: string): string {
  return texto.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

const PRODUTOS = [
  ["Caderno pautado de capa dura, 192 folhas", "R$ 48,90", "#d9b08c"],
  ["Kit com 12 marcadores de texto em tons pastel", "R$ 36,50", "#8fb8a8"],
  ["Agenda semanal 2027 com elástico", "R$ 72,00", "#a7b4d6"],
];

function telaDeEntrar(usuario = "", erro = ""): string {
  return pagina(
    "Entrar na sua conta",
    `<form class="caixa" method="POST" action="/entrar"><h1>Entrar</h1>${erro ? `<p class="erro">${erro}</p>` : ""}
      <label>E-mail<input name="usuario" type="email" autocomplete="username" value="${escapar(usuario)}"></label>
      <label>Senha<input name="senha" type="password" autocomplete="current-password"></label>
      <button type="button" class="leve">Mostrar senha</button> <button type="submit">Entrar</button>
      <p><a href="/cadastro">Criar conta</a></p></form>`,
  );
}

export async function abrirLoja(porta = 0): Promise<LojaDeTeste> {
  const conta = { usuario: "maria.fernanda@exemplo.com.br", senha: "T1mo&girassol 42" };
  const recebidos: string[] = [];

  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://loja");
    let corpo = "";
    for await (const pedaco of req) corpo += pedaco;
    const campos = new URLSearchParams(corpo);
    const logada = (req.headers.cookie ?? "").includes("sessao=ok");
    const responder = (html: string, cabecalhos: Record<string, string> = {}) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...cabecalhos });
      res.end(html);
    };
    const mandarPara = (destino: string, cabecalhos: Record<string, string> = {}) => {
      res.writeHead(303, { Location: destino, ...cabecalhos });
      res.end();
    };

    switch (`${req.method} ${url.pathname}`) {
      case "GET /entrar":
        return responder(telaDeEntrar());
      case "POST /entrar": {
        const certo = campos.get("usuario") === conta.usuario && campos.get("senha") === conta.senha;
        recebidos.push(`login ${certo ? "certo" : "errado"}`);
        if (certo) return mandarPara("/conta", { "Set-Cookie": "sessao=ok; Path=/; HttpOnly" });
        return responder(telaDeEntrar(campos.get("usuario") ?? "", "E-mail ou senha incorretos."));
      }
      case "GET /entrar-em-duas":
        return responder(
          pagina(
            "Acesse sua conta",
            `<form class="caixa" method="POST" action="/entrar-em-duas"><h1>Acesse sua conta</h1>
              <label>E-mail<input name="usuario" type="email"></label><button type="submit">Continuar</button></form>`,
          ),
        );
      case "POST /entrar-em-duas":
        recebidos.push("primeira tela");
        return responder(
          pagina(
            "Acesse sua conta",
            `<form class="caixa" method="POST" action="/entrar"><h1>Digite a senha</h1>
              <input type="hidden" name="usuario" value="${escapar(campos.get("usuario") ?? "")}">
              <label>Senha<input name="senha" type="password"></label><button type="submit">Entrar</button></form>`,
          ),
        );
      case "GET /cadastro":
        return responder(
          pagina(
            "Criar conta",
            `<form class="caixa" method="POST" action="/cadastro"><h1>Criar conta</h1>
              <label>E-mail<input name="usuario" type="email"></label>
              <label>Senha<input name="senha" type="password"></label>
              <label>Repita a senha<input name="senha2" type="password"></label><button type="submit">Criar conta</button></form>`,
          ),
        );
      case "GET /conta":
        if (!logada) return mandarPara("/entrar");
        return responder(
          pagina(
            "Sua conta",
            `<h1>Olá, Maria Fernanda</h1><div class="produto">Pedido 48213 em transporte. Entrega prevista para sexta.</div>
             ${url.searchParams.has("eco") ? `<p>Sua senha é ${escapar(conta.senha)}</p><input value="${escapar(conta.senha)}" aria-label="Senha visível">` : ""}`,
          ),
        );
      case "GET /contato":
        return responder(
          pagina(
            "Fale com a gente",
            `<form class="caixa" method="POST" action="/contato"><h1>Fale com a gente</h1>
              <label>Seu nome<input name="nome"></label><label>Mensagem<textarea name="mensagem" rows="4"></textarea></label>
              <button type="submit">Enviar mensagem</button></form>`,
          ),
        );
      case "POST /contato":
        recebidos.push(`mensagem de ${campos.get("nome") || "ninguém"}: ${campos.get("mensagem")}`);
        return responder(pagina("Mensagem recebida", `<h1>Recebemos a sua mensagem</h1><p><a href="/contato">Escrever outra</a></p>`));
      case "GET /carrinho":
        return responder(
          pagina(
            "Carrinho",
            `<h1>Seu carrinho</h1><div class="produto">Agenda semanal 2027 com elástico<br><b>Total R$ 72,00</b>
              <form method="POST" action="/finalizar"><button type="submit">Finalizar compra</button></form></div>`,
          ),
        );
      case "POST /finalizar":
        recebidos.push("compra");
        return responder(pagina("Pedido feito", "<h1>Pedido 48214 confirmado</h1>"));
      case "GET /lenta":
        await new Promise((r) => setTimeout(r, 2500));
        return responder(pagina("Página lenta", "<h1>Demorou, mas abriu</h1>"));
      default:
        return responder(
          pagina(
            "Papelaria Aurora",
            `<h1>Volta às aulas</h1><div class="vitrine">${PRODUTOS.map(
              ([nome, preco, cor]) =>
                `<div class="produto"><i style="background:${cor}"></i><b>${nome}</b><p>${preco}</p><a class="botao" href="/carrinho">Ver no carrinho</a></div>`,
            ).join("")}</div>`,
          ),
        );
    }
  });

  await new Promise<void>((resolve) => servidor.listen(porta, "127.0.0.1", resolve));
  const endereco = servidor.address();
  const site = `127.0.0.1:${endereco && typeof endereco === "object" ? endereco.port : porta}`;
  return {
    site,
    url: `http://${site}`,
    conta,
    recebidos,
    fechar: () =>
      new Promise((resolve) => {
        servidor.closeAllConnections();
        servidor.close(() => resolve());
      }),
  };
}
