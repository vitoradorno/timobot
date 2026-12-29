import crypto from "node:crypto";
import type { Page } from "playwright-core";
import { comTimeout, esperar } from "./pagina.ts";
import { pertenceAoSite } from "./sites.ts";

export type FimDoLogin =
  /** a página saiu da tela de senha */
  | "entrou"
  /** enviou, mas a página continua mostrando o campo de senha */
  | "recusou"
  /** só deu para preencher o usuário; o campo de senha não apareceu */
  | "sem_senha";

interface CamposDeLogin {
  endereco: string;
  usuario: boolean;
  senha: boolean;
  enviar: boolean;
  /** há campo de senha, mas para criar conta ou trocar a senha */
  cadastro: boolean;
}

/** Scripts que rodam dentro da página vão como texto: o tsx injeta ajudantes (`__name`) em função passada direto. */
const FUNCAO_VISIVEL = `const visivel = (el) => {
    const estilo = getComputedStyle(el);
    const caixa = el.getBoundingClientRect();
    return estilo.visibility !== "hidden" && estilo.display !== "none" && caixa.width > 1 && caixa.height > 1 && !el.disabled;
  };`;

const SCRIPT_HA_SENHA = `(() => {
  ${FUNCAO_VISIVEL}
  return [...document.querySelectorAll('input[type="password"]')].some(visivel);
})()`;

const SCRIPT_CAMPOS_DE_LOGIN = `((marca) => {
  ${FUNCAO_VISIVEL}
  const resultado = { endereco: location.href, usuario: false, senha: false, enviar: false, cadastro: false };
  const marcar = (el, nome) => { el.setAttribute("data-tb-login", marca + ":" + nome); resultado[nome] = true; };
  const pistas = (el) => [el.name, el.id, el.placeholder, el.getAttribute("aria-label"), ...[...(el.labels || [])].map((l) => l.textContent)].join(" ").toLowerCase();
  const autocompletar = (el) => (el.getAttribute("autocomplete") || "").toLowerCase();
  const ehTexto = (el) => ["text", "email", "tel", ""].includes((el.getAttribute("type") || "").toLowerCase());
  const ehBusca = (el) => /busca|search|pesquis/.test(pistas(el)) || Boolean(el.closest('[role="search"]'));
  const depoisDe = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const grupoDe = (el) => el.form || el.closest("form") || document.body;

  const senhas = [...document.querySelectorAll('input[type="password"]')].filter(visivel);
  const deEntrar = senhas.filter((s) =>
    !autocompletar(s).includes("new-password") && senhas.filter((o) => grupoDe(o) === grupoDe(s)).length === 1);
  const senha = deEntrar[0];
  if (!senha && senhas.length > 0) { resultado.cadastro = true; return resultado; }

  const grupo = senha ? grupoDe(senha) : document;
  const textos = [...grupo.querySelectorAll("input")].filter((el) => ehTexto(el) && visivel(el) && !ehBusca(el));
  let usuario = null;
  if (senha) {
    const antes = textos.filter((el) => depoisDe(el, senha));
    usuario = antes.find((el) => /username|email/.test(autocompletar(el))) || antes[antes.length - 1] || null;
  } else {
    // Sem campo de senha à vista só vale o que é claramente de login: o e-mail do rodapé costuma ser de newsletter.
    const telaDeLogin = /log-?in|sign-?in|entrar|acess|auth|conta|account|sso|identif/i.test(location.pathname + " " + document.title);
    usuario = textos.find((el) => /username/.test(autocompletar(el)))
      || (telaDeLogin && textos.find((el) => !el.closest("footer") && (el.type === "email" || /usu[aá]rio|user|login|e-?mail|cpf|telefone|phone/.test(pistas(el)))))
      || null;
  }
  if (senha) { marcar(senha, "senha"); senha.setAttribute("data-tb-segredo", ""); }
  if (usuario) marcar(usuario, "usuario");

  const ultimo = senha || usuario;
  if (ultimo) {
    const dentro = grupoDe(ultimo);
    const textoDo = (b) => (b.innerText || b.value || b.getAttribute("aria-label") || "").trim();
    const naoEhEnvio = /google|facebook|apple|microsoft|github|mostrar|exibir|show|esquec|forgot|criar|cadastr|sign ?up|register|cancel|voltar/i;
    const botoes = [...dentro.querySelectorAll('button, input[type="submit"], [role="button"]')]
      .filter((b) => visivel(b) && depoisDe(ultimo, b) && !naoEhEnvio.test(textoDo(b)));
    const enviar = (dentro !== document.body && botoes.find((b) => b.type === "submit"))
      || botoes.find((b) => /^(entrar|login|log ?in|sign ?in|acessar|continuar|continue|pr[oó]xim|next|avan[cç]ar)/i.test(textoDo(b)));
    if (enviar) marcar(enviar, "enviar");
  }
  return resultado;
})`;

async function haCampoDeSenha(pagina: Page): Promise<boolean | null> {
  if (pagina.isClosed()) return false;
  return (pagina.evaluate(SCRIPT_HA_SENHA) as Promise<boolean>).catch(() => null);
}

async function idadeDaPagina(pagina: Page): Promise<number | null> {
  return (pagina.evaluate("performance.timeOrigin") as Promise<number>).catch(() => null);
}

async function marcarCamposDeLogin(
  pagina: Page,
  site: string,
  liberados: string[],
): Promise<{ marca: string; campos: CamposDeLogin }> {
  const marca = crypto.randomBytes(9).toString("hex");
  const campos = await comTimeout(
    pagina.evaluate(`${SCRIPT_CAMPOS_DE_LOGIN}(${JSON.stringify(marca)})`) as Promise<CamposDeLogin>,
    8_000,
    "A página não respondeu a tempo.",
  );
  const url = new URL(campos.endereco);
  if (!pertenceAoSite(url.host, site) || !(url.protocol === "https:" || liberados.includes(url.host))) {
    throw new Error(`A página agora é de ${url.host}, e a conta é de ${site}. Nada foi preenchido.`);
  }
  return { marca, campos };
}

async function preencherMarcado(pagina: Page, marca: string, campo: "usuario" | "senha", valor: string): Promise<void> {
  const alvo = pagina.locator(`[data-tb-login="${marca}:${campo}"]`);
  try {
    await alvo.click({ timeout: 3_000 }).catch(() => {});
    await alvo.fill(valor, { timeout: 5_000 });
  } catch {
    throw new Error(
      `Não consegui preencher ${campo === "senha" ? "a senha" : "o usuário"} nesta página. Peça para a pessoa assumir o controle e entrar.`,
    );
  }
}

async function enviarLogin(pagina: Page, login: { marca: string; campos: CamposDeLogin }): Promise<void> {
  const marcado = (campo: string) => pagina.locator(`[data-tb-login="${login.marca}:${campo}"]`);
  try {
    if (login.campos.enviar) {
      await marcado("enviar").click({ timeout: 4_000 });
      return;
    }
  } catch {
    // Botão que não aceitou o clique: tenta pelo teclado.
  }
  await marcado(login.campos.senha ? "senha" : "usuario")
    .press("Enter", { timeout: 4_000 })
    .catch(() => {});
}

export async function telaDeLoginNaPagina(
  pagina: Page,
  site: string,
  liberados: string[],
): Promise<"entrar" | "cadastro" | "nenhuma"> {
  const { campos } = await marcarCamposDeLogin(pagina, site, liberados);
  if (campos.cadastro) return "cadastro";
  return campos.senha || campos.usuario ? "entrar" : "nenhuma";
}

export async function preencherLoginNaPagina(
  pagina: Page,
  conta: { site: string; usuario: string; senha: string },
  liberados: string[],
  garantirControleBot: () => void,
  aguardarAssentar: () => Promise<void>,
): Promise<FimDoLogin> {
  const primeira = await marcarCamposDeLogin(pagina, conta.site, liberados);
  if (primeira.campos.cadastro) {
    throw new Error("Esta tela é de criar conta ou trocar senha, e não de entrar. Isso é com a pessoa.");
  }
  if (!primeira.campos.senha && !primeira.campos.usuario) {
    throw new Error("Não achei os campos de usuário e senha nesta página. Abra a tela de login do site e chame de novo.");
  }

  let atual = primeira;
  if (!primeira.campos.senha) {
    if (!conta.usuario) throw new Error("O site pede o usuário primeiro, e a conta guardada não tem usuário.");
    await preencherMarcado(pagina, atual.marca, "usuario", conta.usuario);
    await enviarLogin(pagina, atual);
    let segunda: { marca: string; campos: CamposDeLogin } | null = null;
    for (let i = 0; i < 16; i++) {
      await esperar(500);
      garantirControleBot();
      if (!(await haCampoDeSenha(pagina))) continue;
      const achado = await marcarCamposDeLogin(pagina, conta.site, liberados);
      if (achado.campos.senha && !achado.campos.cadastro) {
        segunda = achado;
        break;
      }
    }
    if (!segunda) return "sem_senha";
    atual = segunda;
  } else if (primeira.campos.usuario && conta.usuario) {
    await preencherMarcado(pagina, atual.marca, "usuario", conta.usuario);
  }

  garantirControleBot();
  await preencherMarcado(pagina, atual.marca, "senha", conta.senha);
  const antes = await idadeDaPagina(pagina);
  await enviarLogin(pagina, atual);

  for (let i = 0; i < 12; i++) {
    await esperar(500);
    if ((await haCampoDeSenha(pagina)) === false) break;
    const agora = await idadeDaPagina(pagina);
    if (antes !== null && agora !== null && agora !== antes) break;
  }
  await aguardarAssentar();
  return (await haCampoDeSenha(pagina)) ? "recusou" : "entrou";
}
