// Adaptado de Rakazo (Apache-2.0): packages/core/src/integrations/mcp-oauth-issuers.ts
import type { Conector } from "../../../compartilhado/tipos.ts";
import type { Ficha, Grupo, GuiaAplicativo } from "../../../compartilhado/aplicativos.ts";
import type { ConectorDetalhado, ModoEntrada } from "../tipos.ts";
import resultados from "./conferido.json" with { type: "json" };
import { enderecos } from "./enderecos.ts";

export interface AplicativoCatalogo extends Ficha {
  categoria: Conector["categoria"];
  grupo: Grupo;
  endereco: string | null;
  modoEntrada: ModoEntrada;
  pontes?: string[];
  passos?: string[];
}

const provas: Record<string, { status: number; endereco: string; aberto: boolean; oauth: boolean; registro: boolean; pkce: boolean | null }> = resultados;
// Testes de registro das referências em 2026-12-12. O anúncio de registro não garante a aceitação do retorno.
const soLocal = new Set(["canva", "intercom", "square", "vercel", "mercadopago", "semrush"]);
// Recusam clientes desconhecidos, ou exigem identificação por documento (ElevenLabs).
const restritos = new Set(["figma", "dropbox", "revenuecat", "gamma", "elevenlabs"]);
const cadastros: Record<string, string> = {
  "meta-ads": "No Meta for Developers, configure o aplicativo de anúncios e solicite os acessos necessários.",
  hubspot: "Na conta de desenvolvedor do HubSpot, crie um MCP Auth App.",
  slack: "Em api.slack.com/apps, crie um aplicativo e abra OAuth & Permissions.",
  asana: "Em app.asana.com/0/my-apps, crie um aplicativo e abra a configuração de entrada.",
  box: "No console de desenvolvimento do Box, crie um aplicativo com autenticação OAuth 2.0.",
};

function modo(marca: string): ModoEntrada {
  const prova = provas[marca];
  if (!enderecos[marca] || !prova || prova.endereco !== enderecos[marca] || ![200, 401].includes(prova.status) ||
      prova.pkce === false || restritos.has(marca)) return "ponte";
  // Render documenta API Keys. O servidor remoto do GitHub aceita um token pessoal sem registrar cliente.
  if (marca === "render" || marca === "github") return "chave";
  // O Google aceita initialize anônimo, mas pede cliente próprio para acessar os dados.
  if (prova.oauth && (cadastros[marca] || prova.endereco.includes(".googleapis.com/"))) return "oauth_cliente";
  if (prova.oauth && !prova.registro) return "ponte";
  if (prova.oauth && prova.registro && prova.pkce) return "oauth";
  return prova.aberto ? "aberto" : "ponte";
}

function passosPara(marca: string, entrada: ModoEntrada) {
  if (entrada === "chave") return [
    marca === "render" ? "No painel do Render, abra Account Settings, API Keys e Create API key."
      : "Em github.com/settings/personal-access-tokens, escolha Generate new token.",
    "Selecione só os recursos e permissões necessários. Gere a chave.",
    "Cole a chave no campo de acesso abaixo.",
  ];
  if (entrada === "oauth_cliente") return [
    cadastros[marca] ?? "Em console.cloud.google.com/auth/clients/create, crie um cliente para aplicativo da Web e habilite a API do serviço.",
    "Salve o endereço de retorno abaixo na lista de endereços autorizados.",
    "Cole aqui o ID e, se houver, o segredo do aplicativo. Depois autorize o acesso.",
  ];
  if (entrada === "ponte") return [
    "Confira na ponte se há uma integração ou um cenário para a ação desejada.",
    "Autorize a conta na ponte e escolha quais ações disponibilizar.",
    "Conecte a ponte aqui e escolha os bots.",
  ];
}

export function montar(ficha: Ficha, grupo: Grupo): AplicativoCatalogo {
  const modoEntrada = modo(ficha.marca);
  const ponte = modoEntrada === "ponte";
  return {
    ...ficha, grupo, modoEntrada,
    categoria: grupo === "loja" || grupo === "marketing" ? "vendas" : grupo === "busca" ? "dados" : grupo,
    endereco: ponte ? null : enderecos[ficha.marca],
    pontes: ponte ? ["composio", "zapier", "make"].filter(m => m !== ficha.marca && modo(m) !== "ponte") : undefined,
    passos: passosPara(ficha.marca, modoEntrada),
  };
}

export function guia(app: AplicativoCatalogo): GuiaAplicativo {
  const { grupo, exemplos, documentacao, apelidos, passos } = app;
  return { grupo, exemplos, documentacao, apelidos, passos };
}

export function comRetorno(item: ConectorDetalhado, enderecoRetorno: string) {
  const bloqueado = item.marca && soLocal.has(item.marca) && new URL(enderecoRetorno).hostname !== "localhost";
  if (!bloqueado || item.origem === "claude" || item.estado === "conectado") return { ...item, enderecoRetorno };
  return {
    ...item, enderecoRetorno, modoEntrada: "ponte" as const, pontes: ["composio", "zapier", "make"],
    passos: passosPara(item.marca!, "ponte"),
    avisoRetorno: "Este aplicativo só aceita a volta para localhost. Use uma instalação local do Timobot ou confira as opções de ponte abaixo.",
  };
}
