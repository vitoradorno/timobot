import type { DatabaseSync } from "node:sqlite";
import type { Conector } from "../../compartilhado/tipos.ts";
import type { ConfigServidor } from "../config.ts";
import { ArmazemAplicativos } from "./armazem.ts";
import {
  reconhecerServidor,
  catalogoSem,
  nomeDeServidorProprio,
  prefixoDasFerramentas,
  prefixoFerramentaApp,
} from "./catalogo.ts";
import { ClienteMcpHttp, type ResultadoChamadaExterna } from "./cliente.ts";
import {
  descobrirOAuth,
  GerenciadorEntrada,
  type ResultadoRetornoOAuth,
} from "./entrada.ts";
import {
  type FerramentaMapeada,
  limparFerramentaBruta,
  mapearFerramentasDosConectores,
  resumirFerramenta,
} from "./ferramentas.ts";
import { aviso, Aviso, type OpcoesRede, Rede, SemAcesso, urlDe } from "./rede.ts";
import type { ConectorDetalhado, ModoEntrada, RegistroConectorMcp, ResultadoDescoberta } from "./tipos.ts";

export interface OpcoesGerenciadorAplicativos {
  db?: DatabaseSync;
  caminhoBanco: string;
  caminhoChaveCofre: string;
  /** Gancho para testes: opções extras da rede (ex.: resolverDns, tempoLimiteMs, limiteBytes). */
  opcoesRede?: (endereco: string, permiteLocal: boolean) => OpcoesRede;
  tempoLimiteMs?: number;
  limiteBytes?: number;
  /** Permite http://localhost para conectores adicionados por quem administra a instalação. */
  permiteLocal?: boolean;
}

export class GerenciadorAplicativos {
  readonly armazem: ArmazemAplicativos;
  readonly entrada: GerenciadorEntrada;
  private readonly clientes = new Map<string, ClienteMcpHttp>();
  private readonly opcoes: OpcoesGerenciadorAplicativos;

  constructor(opcoes: OpcoesGerenciadorAplicativos) {
    this.opcoes = opcoes;
    this.armazem = new ArmazemAplicativos({
      db: opcoes.db,
      caminhoBanco: opcoes.caminhoBanco,
      caminhoChaveCofre: opcoes.caminhoChaveCofre,
    });
    this.entrada = new GerenciadorEntrada(this.armazem);
  }

  criarRede(endereco: string, permiteLocal = this.opcoes.permiteLocal ?? false): Rede {
    const extra = this.opcoes.opcoesRede?.(endereco, permiteLocal);
    return new Rede(endereco, extra ?? { permiteLocal });
  }

  /**
   * Lista conectores do espaço (MCP próprio), da conta Claude (se permitido e sem duplicar os do espaço)
   * e do catálogo oficial. Quando o mesmo app existe dos dois jeitos, o do espaço ganha.
   */
  listar(opcoes: { semCatalogo?: boolean; claudeConectores?: Conector[]; contaDaMaquina?: boolean } = {}): ConectorDetalhado[] {
    const proprios = this.armazem.listar();
    const acessos = this.armazem.resumoAcessos();

    const listaEspaco: ConectorDetalhado[] = proprios.map((c) => {
      const acesso = acessos.get(c.id);
      const catalogo = reconhecerServidor(c.marca ?? c.nome, c.endereco);
      const modoEntrada: ModoEntrada = catalogo?.modoEntrada ?? "oauth";
      return {
        id: c.id,
        nome: c.nome,
        descricao: c.descricao || catalogo?.descricao || "Servidor MCP conectado",
        categoria: c.categoria,
        estado: c.estado,
        origem: "mcp",
        endereco: c.endereco,
        marca: catalogo?.marca ?? null,
        padrao: `${prefixoFerramentaApp(c)}*`,
        conta: acesso?.conta || null,
        aviso: c.aviso,
        ferramentas: c.ferramentas.map((f) => resumirFerramenta(f, c.nome)),
        totalFerramentas: c.ferramentas.length,
        modoEntrada,
        autenticado: Boolean(acesso),
      };
    });

    const marcasEspaco = new Set(listaEspaco.map((c) => c.marca?.toLowerCase()).filter(Boolean));
    const nomesEspaco = new Set(listaEspaco.map((c) => c.nome.toLowerCase()));

    const listaClaude: ConectorDetalhado[] = opcoes.contaDaMaquina
      ? (opcoes.claudeConectores ?? [])
          .filter((c) => {
            if (c.marca && marcasEspaco.has(c.marca.toLowerCase())) return false;
            if (nomesEspaco.has(c.nome.toLowerCase())) return false;
            return true;
          })
          .map((c) => ({
            ...c,
            padrao: `${prefixoDasFerramentas(c)}*`,
          }))
      : [];

    const presentes = [...listaEspaco, ...listaClaude];
    return opcoes.semCatalogo ? presentes : [...presentes, ...catalogoSem(presentes)];
  }

  buscarDetalhado(id: string): ConectorDetalhado | null {
    const c = this.armazem.buscar(id);
    if (!c) return null;
    const acesso = this.armazem.resumoAcessos().get(c.id);
    const catalogo = reconhecerServidor(c.marca ?? c.nome, c.endereco);
    return {
      id: c.id,
      nome: c.nome,
      descricao: c.descricao || catalogo?.descricao || "Servidor MCP conectado",
      categoria: c.categoria,
      estado: c.estado,
      origem: "mcp",
      endereco: c.endereco,
      marca: catalogo?.marca ?? null,
      padrao: `${prefixoFerramentaApp(c)}*`,
      conta: acesso?.conta || null,
      aviso: c.aviso,
      ferramentas: c.ferramentas.map((f) => resumirFerramenta(f, c.nome)),
      totalFerramentas: c.ferramentas.length,
      modoEntrada: catalogo?.modoEntrada ?? "oauth",
      autenticado: Boolean(acesso),
    };
  }

  /** Sonda um endereço MCP para descobrir nome, ferramentas e se precisa de OAuth ou chave. */
  async descobrir(enderecoBruto: string, permiteLocal: boolean, sinal?: AbortSignal): Promise<ResultadoDescoberta> {
    const url = urlDe(enderecoBruto.trim());
    const rede = this.criarRede(url.href, permiteLocal);
    await rede.conferir(url);

    const nomeFallback = sugerirNomePorUrl(url);
    const cliente = new ClienteMcpHttp({
      endereco: url.href,
      rede,
      tempoLimiteMs: this.opcoes.tempoLimiteMs ?? 12_000,
      limiteBytes: this.opcoes.limiteBytes,
    });

    try {
      const info = await cliente.inicializar(sinal);
      const ferramentas = await cliente.listarFerramentas(sinal);
      await cliente.fechar();
      return {
        endereco: url.href,
        nomeSugerido: info.nome !== "Servidor MCP" ? info.nome : nomeFallback,
        modo: "aberto",
        servidor: { nome: info.nome, versao: info.versao },
        totalFerramentas: ferramentas.length,
      };
    } catch (erro) {
      await cliente.fechar().catch(() => {});
      if (erro instanceof SemAcesso) {
        try {
          const meta = await descobrirOAuth(url.href, rede, { desafio: erro.desafio, sinal });
          return {
            endereco: url.href,
            nomeSugerido: nomeFallback,
            modo: meta.registrationEndpoint ? "oauth" : "oauth_cliente",
            suportaRegistroDinamico: Boolean(meta.registrationEndpoint),
            aviso: meta.registrationEndpoint
              ? undefined
              : "Este servidor usa OAuth, mas pede ID e segredo de cliente cadastrados por você.",
          };
        } catch (erroOAuth) {
          if (erroOAuth instanceof Aviso && erroOAuth.message.startsWith("Endereço bloqueado")) throw erroOAuth;
          return {
            endereco: url.href,
            nomeSugerido: nomeFallback,
            modo: "chave",
            aviso: "Este servidor pede uma chave de acesso no cabeçalho (ex.: Authorization).",
          };
        }
      }
      throw erro;
    }
  }

  async criar(dados: {
    nome: string;
    endereco: string;
    descricao?: string;
    categoria?: Conector["categoria"];
    marca?: string | null;
    clienteId?: string;
    clienteSegredo?: string;
    cabecalhoNome?: string;
    cabecalhoValor?: string;
    permiteLocal: boolean;
  }): Promise<ConectorDetalhado> {
    const url = urlDe(dados.endereco.trim());
    const rede = this.criarRede(url.href, dados.permiteLocal);
    await rede.conferir(url);

    const slugNovo = nomeDeServidorProprio({ id: "", nome: dados.nome });
    if (this.armazem.listar().some((x) => nomeDeServidorProprio(x) === slugNovo)) {
      throw new Aviso("Já existe um aplicativo com esse nome neste espaço. Escolha outro.");
    }

    const cat = reconhecerServidor(dados.marca ?? dados.nome, url.href);
    const registro = this.armazem.criar({
      nome: dados.nome.trim(),
      descricao: dados.descricao?.trim() || cat?.descricao || "Servidor MCP conectado",
      categoria: dados.categoria ?? cat?.categoria ?? "outros",
      endereco: url.href,
      marca: cat?.marca ?? null,
      estado: "precisa_entrar",
    });

    if (dados.cabecalhoValor?.trim()) {
      this.guardarChaveFixa(registro.id, dados.cabecalhoNome?.trim() || "Authorization", dados.cabecalhoValor.trim());
    } else if (dados.clienteId?.trim()) {
      this.armazem.guardarAcesso(registro.id, {
        conta: "",
        segredo: {
          tipo: "oauth",
          clientId: dados.clienteId.trim(),
          clientSecret: dados.clienteSegredo?.trim() || undefined,
        },
      });
    }

    // Tenta conectar agora: se for aberto ou com chave fixa válida, já fica conectado e com ferramentas.
    if (!dados.clienteId?.trim()) {
      try {
        await this.sincronizarFerramentas(registro.id, dados.permiteLocal);
      } catch (erro) {
        if (erro instanceof SemAcesso) {
          this.armazem.atualizar(registro.id, {
            estado: "precisa_entrar",
            aviso: dados.cabecalhoValor?.trim() ? erro.message : null,
          });
        } else {
          this.armazem.atualizar(registro.id, { estado: "erro", aviso: aviso(erro) });
        }
      }
    }

    return this.buscarDetalhado(registro.id)!;
  }

  guardarChaveFixa(conectorId: string, cabecalhoNome: string, cabecalhoValor: string): void {
    const nomeLimpo = cabecalhoNome.trim() || "Authorization";
    const valorLimpo =
      nomeLimpo.toLowerCase() === "authorization" && !/^(Bearer|Basic|Token)\s+/i.test(cabecalhoValor.trim())
        ? `Bearer ${cabecalhoValor.trim()}`
        : cabecalhoValor.trim();
    this.armazem.guardarAcesso(conectorId, {
      conta: "Conectado com chave de acesso",
      segredo: {
        tipo: "chave",
        cabecalhoNome: nomeLimpo,
        cabecalhoValor: valorLimpo,
      },
      expiraEm: null,
    });
  }

  async iniciarEntrada(dados: {
    conectorId: string;
    redirectUri: string;
    espacoId: string;
    pessoaId: string | null;
    permiteLocal: boolean;
    clienteId?: string;
    clienteSegredo?: string;
    cabecalhoNome?: string;
    cabecalhoValor?: string;
    sinal?: AbortSignal;
  }): Promise<{ conectado: true; conector: ConectorDetalhado } | { conectado: false; endereco: string }> {
    const reg = this.armazem.buscar(dados.conectorId);
    if (!reg) throw new Aviso("Aplicativo não encontrado.");

    await this.fecharCliente(reg.id);

    if (dados.cabecalhoValor?.trim()) {
      this.guardarChaveFixa(reg.id, dados.cabecalhoNome?.trim() || "Authorization", dados.cabecalhoValor.trim());
      await this.sincronizarFerramentas(reg.id, dados.permiteLocal, dados.sinal);
      return { conectado: true, conector: this.buscarDetalhado(reg.id)! };
    }

    const rede = this.criarRede(reg.endereco, dados.permiteLocal);
    // Sonda 401 para pegar `WWW-Authenticate` (resource_metadata / scope) se o servidor enviar.
    let desafio = "";
    // No Google, listar ferramentas sem autenticação não dá acesso aos dados.
    const exigeCadastro = new URL(reg.endereco).hostname.endsWith(".googleapis.com") &&
      (dados.clienteId || this.armazem.lerAcesso(reg.id)?.segredo.clientId);
    if (!exigeCadastro) {
      try {
        const sonda = new ClienteMcpHttp({
          endereco: reg.endereco,
          rede,
          tempoLimiteMs: this.opcoes.tempoLimiteMs ?? 10_000,
          limiteBytes: this.opcoes.limiteBytes,
        });
        await sonda.inicializar(dados.sinal);
        const ferramentas = (await sonda.listarFerramentas(dados.sinal)).map(limparFerramentaBruta);
        await sonda.fechar();
        this.armazem.atualizar(reg.id, { estado: "conectado", aviso: null, ferramentas });
        return { conectado: true, conector: this.buscarDetalhado(reg.id)! };
      } catch (erro) {
        if (erro instanceof SemAcesso) {
          desafio = erro.desafio;
        } else if (erro instanceof Aviso && erro.message.startsWith("Endereço bloqueado")) {
          throw erro;
        }
      }
    }

    const { endereco } = await this.entrada.iniciarEntrada({
      conectorId: reg.id,
      enderecoMcp: reg.endereco,
      redirectUri: dados.redirectUri,
      espacoId: dados.espacoId,
      pessoaId: dados.pessoaId,
      rede,
      clienteId: dados.clienteId,
      clienteSegredo: dados.clienteSegredo,
      desafio,
      sinal: dados.sinal,
    });
    return { conectado: false, endereco };
  }

  async concluirRetorno(dados: {
    code: string | null;
    state: string | null;
    error: string | null;
    iss?: string | null;
    espacoId: string;
    pessoaId: string | null;
    permiteLocal: boolean;
    sinal?: AbortSignal;
  }): Promise<ResultadoRetornoOAuth> {
    const res = await this.entrada.concluirRetorno({
      ...dados,
      redePara: (conectorId) => {
        const reg = this.armazem.buscar(conectorId);
        return this.criarRede(reg?.endereco ?? "https://invalido.invalid", dados.permiteLocal);
      },
    });
    if (!res.ok || !res.conectorId) return res;

    try {
      await this.fecharCliente(res.conectorId);
      await this.sincronizarFerramentas(res.conectorId, dados.permiteLocal, dados.sinal);
    } catch (erro) {
      const msg = aviso(erro);
      this.armazem.atualizar(res.conectorId, { estado: "erro", aviso: msg });
      return { ok: false, conectorId: res.conectorId, mensagem: msg };
    }
    return res;
  }

  async sincronizarFerramentas(conectorId: string, permiteLocal = this.opcoes.permiteLocal ?? false, sinal?: AbortSignal): Promise<ConectorDetalhado> {
    const reg = this.armazem.buscar(conectorId);
    if (!reg) throw new Aviso("Aplicativo não encontrado.");

    const brutas = await this.comRenovacao(reg, permiteLocal, sinal, (cliente) => cliente.listarFerramentas(sinal));
    const limpas = brutas.map(limparFerramentaBruta);
    this.armazem.atualizar(conectorId, { estado: "conectado", aviso: null, ferramentas: limpas });
    return this.buscarDetalhado(conectorId)!;
  }

  async chamarFerramenta(
    conectorId: string,
    nomeOriginal: string,
    args: Record<string, unknown>,
    sinal?: AbortSignal,
    permiteLocal = this.opcoes.permiteLocal ?? false,
  ): Promise<ResultadoChamadaExterna> {
    const reg = this.armazem.buscar(conectorId);
    if (!reg) throw new Aviso("Aplicativo não encontrado.");
    return this.comRenovacao(reg, permiteLocal, sinal, (cliente) => cliente.chamarFerramenta(nomeOriginal, args, sinal));
  }

  async desconectar(conectorId: string): Promise<ConectorDetalhado | null> {
    const reg = this.armazem.buscar(conectorId);
    if (!reg) return null;
    await this.fecharCliente(conectorId);
    const salvo = this.armazem.lerAcesso(conectorId)?.segredo;
    if (salvo?.tipo === "oauth" && salvo.clientId) {
      this.armazem.guardarAcesso(conectorId, {
        conta: "",
        segredo: {
          tipo: "oauth",
          clientId: salvo.clientId,
          clientSecret: salvo.clientSecret,
          tokenEndpoint: salvo.tokenEndpoint,
          authorizationEndpoint: salvo.authorizationEndpoint,
          resource: salvo.resource,
        },
        expiraEm: null,
      });
    } else {
      this.armazem.removerAcesso(conectorId);
    }
    this.armazem.atualizar(conectorId, { estado: "precisa_entrar", aviso: null, ferramentas: [] });
    return this.buscarDetalhado(conectorId);
  }

  async remover(conectorId: string): Promise<boolean> {
    await this.fecharCliente(conectorId);
    return this.armazem.remover(conectorId);
  }

  /** Ferramentas mapeadas dos aplicativos conectados e autorizados para este bot. */
  ferramentasDoBot(conectoresIds: string[]): FerramentaMapeada[] {
    if (conectoresIds.length === 0) return [];
    const permitidos = new Set(conectoresIds);
    const ativos = this.armazem.listar().filter((c) => c.estado === "conectado" && permitidos.has(c.id));
    return mapearFerramentasDosConectores(ativos);
  }

  async fechar(): Promise<void> {
    for (const id of [...this.clientes.keys()]) {
      await this.fecharCliente(id);
    }
    this.armazem.fechar();
  }

  private async comRenovacao<T>(
    reg: RegistroConectorMcp,
    permiteLocal: boolean,
    sinal: AbortSignal | undefined,
    executar: (cliente: ClienteMcpHttp) => Promise<T>,
  ): Promise<T> {
    const rede = this.criarRede(reg.endereco, permiteLocal);
    const cliente = this.obterOuCriarCliente(reg, rede, permiteLocal);
    try {
      return await executar(cliente);
    } catch (erro) {
      if (!(erro instanceof SemAcesso)) throw erro;
      const acesso = this.armazem.lerAcesso(reg.id);
      if (acesso?.segredo.tipo === "oauth" && acesso.segredo.refreshToken) {
        await this.entrada.renovarSemCorrida(reg.id, rede, sinal);
        // Fecha o cliente antigo (que pode ter sessão presa ao token velho) e tenta uma vez com o token novo.
        await this.fecharCliente(reg.id);
        const novoCliente = this.obterOuCriarCliente(reg, rede, permiteLocal);
        try {
          return await executar(novoCliente);
        } catch (erro2) {
          if (erro2 instanceof SemAcesso) {
            this.armazem.atualizar(reg.id, { estado: "precisa_entrar", aviso: "A autorização venceu. Entre de novo no aplicativo." });
          }
          throw erro2;
        }
      }
      this.armazem.atualizar(reg.id, { estado: "precisa_entrar", aviso: erro.message });
      throw erro;
    }
  }

  private obterOuCriarCliente(reg: RegistroConectorMcp, rede: Rede, permiteLocal: boolean): ClienteMcpHttp {
    const existente = this.clientes.get(reg.id);
    if (existente) return existente;
    const cliente = new ClienteMcpHttp({
      endereco: reg.endereco,
      rede,
      cabecalhos: () => this.entrada.obterCabecalhos(reg.id, rede),
      tempoLimiteMs: this.opcoes.tempoLimiteMs,
      limiteBytes: this.opcoes.limiteBytes,
      aoMudarFerramentas: () => {
        void this.sincronizarFerramentas(reg.id, permiteLocal).catch(() => {});
      },
    });
    this.clientes.set(reg.id, cliente);
    return cliente;
  }

  private async fecharCliente(conectorId: string): Promise<void> {
    const cliente = this.clientes.get(conectorId);
    if (!cliente) return;
    this.clientes.delete(conectorId);
    await cliente.fechar().catch(() => {});
  }
}

function sugerirNomePorUrl(url: URL): string {
  const host = url.hostname.replace(/^(mcp|api|connect|www)\./i, "");
  const primeiro = host.split(".")[0] || "Aplicativo";
  return primeiro.charAt(0).toUpperCase() + primeiro.slice(1);
}

const INSTANCIAS = new Map<string, GerenciadorAplicativos>();

/** Reaproveita o mesmo gerenciador (sessões MCP e fluxos OAuth em aberto) entre rotas e ferramentas do mesmo espaço. */
export function obterGerenciadorAplicativos(config: ConfigServidor, db?: DatabaseSync): GerenciadorAplicativos {
  const chave = config.caminhoBanco;
  let inst = INSTANCIAS.get(chave);
  if (!inst) {
    inst = new GerenciadorAplicativos({
      db,
      caminhoBanco: config.caminhoBanco,
      caminhoChaveCofre: config.caminhoChaveCofre,
      permiteLocal: config.contaDaMaquina,
    });
    INSTANCIAS.set(chave, inst);
  }
  return inst;
}

export async function fecharGerenciadorAplicativos(caminhoBanco: string): Promise<void> {
  const inst = INSTANCIAS.get(caminhoBanco);
  if (!inst) return;
  INSTANCIAS.delete(caminhoBanco);
  await inst.fechar();
}
