import fs from "node:fs";
import path from "node:path";
import type { FonteDeDados } from "../cerebro/trava.ts";
import type { ConfigServidor } from "../config.ts";
import { mesmoSite } from "./sites.ts";

interface RegistroDadosPasta {
  fontes: FonteDeDados[];
  /** sites em que a pessoa usou o navegador do bot com as próprias mãos: podem ter ficado logados */
  sites: string[];
  atualizadoEm: string;
}

const MAX_SITES = 200;

/** Verifica recursivamente se há algum arquivo na pasta do bot (ignora pastas vazias como Downloads). */
export function pastaDoBotVazia(pastaBot: string): boolean {
  if (!fs.existsSync(pastaBot)) return true;
  const pilha = [pastaBot];
  while (pilha.length > 0) {
    const dir = pilha.pop()!;
    let entradas: fs.Dirent[];
    try {
      entradas = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const item of entradas) {
      if (item.isDirectory()) pilha.push(path.join(dir, item.name));
      else return false;
    }
  }
  return true;
}

/**
 * Lembra quais bots guardam arquivos que nasceram de dados da pessoa e em que sites ela mexeu pelo computador dele.
 * O registro fica em `pastaComputadores` (0700, fora da pasta do bot) para o bot nunca conseguir apagar.
 * Esvaziar a pasta não apaga a marca: o bot pode ter levado uma cópia para a casa dele. Quem limpa é a pessoa.
 */
export class DadosDasPastas {
  constructor(private readonly config: ConfigServidor) {}

  private arquivo(botId: string): string {
    return path.join(this.config.pastaComputadores, `${path.basename(botId)}.dados.json`);
  }

  private ler(botId: string): Pick<RegistroDadosPasta, "fontes" | "sites"> {
    try {
      const bruto = JSON.parse(fs.readFileSync(this.arquivo(botId), "utf8")) as Partial<RegistroDadosPasta>;
      return {
        fontes: (Array.isArray(bruto.fontes) ? bruto.fontes : []).filter((f) => Boolean(typeof f?.nome === "string" && f.nome.trim())),
        sites: (Array.isArray(bruto.sites) ? bruto.sites : []).filter((x) => typeof x === "string" && x),
      };
    } catch {
      return { fontes: [], sites: [] };
    }
  }

  private gravar(botId: string, { fontes, sites }: Pick<RegistroDadosPasta, "fontes" | "sites">): void {
    fs.mkdirSync(this.config.pastaComputadores, { recursive: true, mode: 0o700 });
    const registro: RegistroDadosPasta = { fontes, sites: sites.slice(-MAX_SITES), atualizadoEm: new Date().toISOString() };
    const caminho = this.arquivo(botId);
    fs.writeFileSync(`${caminho}.novo`, JSON.stringify(registro), { mode: 0o600 });
    fs.renameSync(`${caminho}.novo`, caminho);
  }

  fontes(botId: string): FonteDeDados[] {
    return this.ler(botId).fontes;
  }

  marcar(botId: string, novas: FonteDeDados[]): void {
    const { fontes, sites } = this.ler(botId);
    const atuais = new Map(fontes.map((f) => [f.nome, f]));
    const faltam = novas.filter((f) => f.nome.trim() && !atuais.has(f.nome));
    if (faltam.length === 0) return;
    this.gravar(botId, { fontes: [...fontes, ...faltam], sites });
  }

  /** O navegador do bot guarda o login que a pessoa fez ali: o que aparecer nesse site é dela. */
  anotarSite(botId: string, site: string): void {
    const { fontes, sites } = this.ler(botId);
    if (!site || sites.includes(site)) return;
    this.gravar(botId, { fontes, sites: [...sites, site] });
  }

  siteDaPessoa(botId: string, site: string): boolean {
    return this.ler(botId).sites.some((s) => mesmoSite(s, site));
  }

  /** A pessoa conferiu a pasta e tirou a marca. Os sites continuam: os logins ainda estão lá. */
  limpar(botId: string): void {
    const { sites } = this.ler(botId);
    if (sites.length) this.gravar(botId, { fontes: [], sites });
    else this.esquecer(botId);
  }

  esquecer(botId: string): void {
    fs.rmSync(this.arquivo(botId), { force: true });
  }
}
