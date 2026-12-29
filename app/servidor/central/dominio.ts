// Domínio próprio. A pessoa escreve `bots.empresa.com.br`; aqui se mostra a linha de DNS, confere até ela valer, liga o
// HTTPS (ou o túnel) e só então troca o endereço oficial.
//
// O pedido e o andamento ficam no banco da central: a tela e o comando `timobot dominio` escrevem o pedido, e só o
// servidor mexe no Docker e no endereço que vale.
import crypto from "node:crypto";
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { transacao } from "./banco.ts";
import type { EstadoDoEndereco, FaseDoEndereco, ModoDoEndereco, PedidoDeEndereco, RegistroDeDns } from "../../compartilhado/instalacao.ts";
import { ehDaCloudflare, lerDominio, mesmoIp, type Rede, registrosDe, zonaPeloNome } from "./dominio-rede.ts";
import { classificarRegistro, ErroDaWeb, type ServidorWeb } from "./dominio-web.ts";

const CHAVE_DO_PEDIDO = "endereco_pedido";
const CHAVE_DO_ANDAMENTO = "endereco_andamento";
const CHAVE_DO_ENDERECO = "endereco";
const CHAVE_DO_MODO = "endereco_modo";
const CHAVE_DO_TUNEL = "endereco_tunel";
/** código ainda não provado: só toma o lugar do que vale quando o endereço novo responde */
const CHAVE_DO_TUNEL_NOVO = "endereco_tunel_novo";

export class ErroDeEndereco extends Error {}

interface Pedido {
  id: string;
  /** null: desligar o domínio */
  dominio: string | null;
  modo: ModoDoEndereco;
}

export interface Andamento {
  pedidoId: string;
  fase: FaseDoEndereco;
  modo: ModoDoEndereco;
  dominio: string | null;
  zona: string | null;
  registros: RegistroDeDns[];
  encontrado: string[];
  texto: string;
  conferidoEm: string | null;
  pedidoEm: string;
  semConfirmacaoDeFora: boolean;
}

const ler = (db: DatabaseSync, chave: string): string | null =>
  (db.prepare("SELECT valor FROM instalacao WHERE chave = ?").get(chave) as { valor: string } | undefined)?.valor ?? null;

const gravar = (db: DatabaseSync, chave: string, valor: string) =>
  void db.prepare("INSERT INTO instalacao (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor").run(chave, valor);

const apagar = (db: DatabaseSync, chave: string) => void db.prepare("DELETE FROM instalacao WHERE chave = ?").run(chave);

function lerJsonDe<T>(db: DatabaseSync, chave: string): T | null {
  try {
    const texto = ler(db, chave);
    return texto ? (JSON.parse(texto) as T) : null;
  } catch {
    return null;
  }
}

export const enderecoGuardado = (db: DatabaseSync) => ler(db, CHAVE_DO_ENDERECO);
export const andamentoGuardado = (db: DatabaseSync) => lerJsonDe<Andamento>(db, CHAVE_DO_ANDAMENTO);

/** O código do túnel é uma senha: vai cifrado com uma chave tirada da chave do cofre. */
function chaveDoTunel(arquivoDaChave: string): Buffer {
  // Quem cria a chave é o cofre, ao abrir um espaço. Criar outra aqui trancaria as senhas que só a antiga abre.
  if (!fs.existsSync(arquivoDaChave)) throw new Error(`A chave do cofre sumiu de ${arquivoDaChave}. Restaure o arquivo de uma cópia.`);
  return Buffer.from(crypto.hkdfSync("sha256", fs.readFileSync(arquivoDaChave), Buffer.alloc(0), "timobot:tunel", 32));
}

function cifrar(valor: string, arquivoDaChave: string): string {
  const vetor = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv("aes-256-gcm", chaveDoTunel(arquivoDaChave), vetor);
  const dados = Buffer.concat([cifra.update(valor, "utf8"), cifra.final()]);
  return Buffer.concat([vetor, cifra.getAuthTag(), dados]).toString("base64");
}

function decifrar(texto: string, arquivoDaChave: string): string {
  const bruto = Buffer.from(texto, "base64");
  const cifra = crypto.createDecipheriv("aes-256-gcm", chaveDoTunel(arquivoDaChave), bruto.subarray(0, 12));
  cifra.setAuthTag(bruto.subarray(12, 28));
  return Buffer.concat([cifra.update(bruto.subarray(28)), cifra.final()]).toString("utf8");
}

/** A Cloudflare mostra o código dentro de um comando inteiro; a pessoa costuma colar tudo. */
export function lerCodigoDoTunel(bruto: unknown): string | null {
  const texto = typeof bruto === "string" ? bruto.trim() : "";
  if (!texto) return null;
  const achado = /\beyJ[A-Za-z0-9_\-+/=]{40,}/.exec(texto);
  if (!achado) throw new ErroDeEndereco("Este código não parece o de um túnel. Ele começa com eyJ e é bem comprido.");
  return achado[0];
}

/** Guarda o que a pessoa quer. O servidor faz o resto. */
export function pedirEndereco(db: DatabaseSync, arquivoDaChave: string, pedido: PedidoDeEndereco | null): string {
  let dominio: string | null = null;
  const modo = pedido?.modo === "tunel" ? "tunel" : "direto";
  if (pedido) {
    try {
      dominio = lerDominio(pedido.dominio);
    } catch (erro) {
      throw new ErroDeEndereco((erro as Error).message);
    }
    if (modo === "tunel") {
      const codigo = lerCodigoDoTunel(pedido.codigo);
      if (codigo) gravar(db, CHAVE_DO_TUNEL_NOVO, cifrar(codigo, arquivoDaChave));
      else if (!ler(db, CHAVE_DO_TUNEL) && !ler(db, CHAVE_DO_TUNEL_NOVO)) throw new ErroDeEndereco("Cole o código do túnel que a Cloudflare mostrou.");
      // Voltar ao endereço que já vale é voltar ao código dele.
      const vale = enderecoGuardado(db);
      if (!codigo && vale && new URL(vale).hostname === dominio) apagar(db, CHAVE_DO_TUNEL_NOVO);
    }
  }
  if (modo !== "tunel" || !dominio) apagar(db, CHAVE_DO_TUNEL_NOVO);
  const novo: Pedido = { id: crypto.randomUUID(), dominio, modo };
  gravar(db, CHAVE_DO_PEDIDO, JSON.stringify(novo));
  return novo.id;
}

export interface OpcoesDoDominio {
  db: DatabaseSync;
  /** o mesmo arquivo da chave do cofre */
  arquivoDaChave: string;
  /** `TIMOBOT_ENDERECO`: quando vem da configuração do servidor, ninguém muda por aqui */
  fixo: string | null;
  portaDoApp: () => number;
  temConta: () => boolean;
  /** passa a valer (ou deixa de valer) o endereço por onde as pessoas entram */
  publicar: (endereco: string | null) => void;
  web: ServidorWeb;
  rede: Rede;
  portaHttps?: number;
  tempos?: Partial<typeof TEMPOS>;
}

const TEMPOS = { olharPedido: 2000, entreConferencias: 5000, esperarCertificado: 120_000, entreProvas: 2000 };

export class Dominio {
  private relogio: NodeJS.Timeout | null = null;
  private andando: Promise<void> = Promise.resolve();
  private parado = false;
  private forcar = false;
  private readonly tempos: typeof TEMPOS;

  constructor(private readonly o: OpcoesDoDominio) {
    this.tempos = { ...TEMPOS, ...o.tempos };
    const guardado = enderecoGuardado(o.db);
    if (!o.fixo && guardado) o.publicar(guardado);
  }

  /** Começa a olhar os pedidos. Religa o servidor da frente se o domínio já estava valendo. */
  ligar(): void {
    this.parado = false;
    this.andando = this.religar().catch((erro: unknown) => console.error("O endereço próprio não religou:", mensagem(erro)));
    const depois = () => {
      if (this.parado) return;
      this.relogio = setTimeout(() => void this.passo().finally(depois), this.tempos.olharPedido);
      this.relogio.unref();
    };
    depois();
  }

  async desligar(): Promise<void> {
    this.parado = true;
    if (this.relogio) clearTimeout(this.relogio);
    await this.andando;
  }

  /** Volta o endereço que vale, pelo nome e modo confirmados. O pedido que estiver no meio segue à parte. */
  private async religar(): Promise<void> {
    const guardado = enderecoGuardado(this.o.db);
    if (this.o.fixo || !guardado || (await this.o.web.ligado())) return;
    const nome = new URL(guardado).hostname;
    const modo = this.modoQueVale();
    await this.subir(modo, nome);
    const andamento = andamentoGuardado(this.o.db);
    // Um túnel novo esperando a rota não pode ser confundido com o de antes, que acabou de voltar.
    if (andamento?.modo === "tunel" && andamento.fase === "dns_errado" && (andamento.dominio !== nome || modo !== "tunel" || ler(this.o.db, CHAVE_DO_TUNEL_NOVO))) {
      this.anotar(andamento, { fase: "falhou", texto: "O Timobot voltou para o endereço de antes. Para trocar, tente de novo." });
    }
  }

  private modoQueVale(): ModoDoEndereco {
    return ler(this.o.db, CHAVE_DO_MODO) === "tunel" ? "tunel" : "direto";
  }

  /** `pedido`: usa o código de túnel que ainda está sendo provado, se houver. */
  private subir(modo: ModoDoEndereco, dominio: string, pedido = false): Promise<void> {
    if (modo === "direto") return this.o.web.ligarHttps(dominio);
    const cifrado = (pedido ? ler(this.o.db, CHAVE_DO_TUNEL_NOVO) : null) ?? ler(this.o.db, CHAVE_DO_TUNEL);
    if (!cifrado) throw new ErroDaWeb("falhou", "Falta o código do túnel. Cole o código de novo.");
    return this.o.web.ligarTunel(decifrar(cifrado, this.o.arquivoDaChave));
  }

  estado(): Omit<EstadoDoEndereco, "conferencia"> {
    const andamento = andamentoGuardado(this.o.db);
    const pedido = lerJsonDe<Pedido>(this.o.db, CHAVE_DO_PEDIDO);
    // Pedido que o servidor ainda não leu já aparece como "conferindo".
    const novo = pedido && pedido.id !== andamento?.pedidoId ? pedido : null;
    const base = {
      endereco: this.o.fixo ?? enderecoGuardado(this.o.db),
      fixo: this.o.fixo !== null,
      temCodigoDoTunel: (ler(this.o.db, CHAVE_DO_TUNEL) ?? ler(this.o.db, CHAVE_DO_TUNEL_NOVO)) !== null,
      porta: this.o.portaDoApp(),
    };
    if (this.o.fixo) {
      return { ...base, fase: "pronto", modo: "direto", dominio: new URL(this.o.fixo).hostname, zona: null, registros: [], encontrado: [], texto: "", conferidoEm: null, semConfirmacaoDeFora: false };
    }
    if (novo?.dominio) {
      return { ...base, fase: "esperando_dns", modo: novo.modo, dominio: novo.dominio, zona: zonaPeloNome(novo.dominio), registros: [], encontrado: [], texto: "Começando a conferir.", conferidoEm: null, semConfirmacaoDeFora: false };
    }
    if (!andamento || novo) {
      return { ...base, fase: "sem", modo: "direto", dominio: null, zona: null, registros: [], encontrado: [], texto: "", conferidoEm: null, semConfirmacaoDeFora: false };
    }
    const { pedidoId: _id, pedidoEm: _em, ...publico } = andamento;
    return { ...base, ...publico };
  }

  pedir(pedido: PedidoDeEndereco): void {
    if (this.o.fixo) throw new ErroDeEndereco("O endereço vem da configuração do servidor. Mude TIMOBOT_ENDERECO lá.");
    if (!this.o.temConta()) throw new ErroDeEndereco("Crie a primeira conta antes de abrir o Timobot para fora.");
    pedirEndereco(this.o.db, this.o.arquivoDaChave, pedido);
    void this.passo();
  }

  remover(): Promise<void> {
    if (this.o.fixo) throw new ErroDeEndereco("O endereço vem da configuração do servidor. Mude TIMOBOT_ENDERECO lá.");
    pedirEndereco(this.o.db, this.o.arquivoDaChave, null);
    return this.passo();
  }

  /** Larga o pedido que não terminou. Se já havia um endereço valendo, ele fica. */
  desistir(): Promise<void> {
    const antes = enderecoGuardado(this.o.db);
    if (this.o.fixo || !antes) return this.remover();
    this.o.publicar(antes);
    this.pedir({ dominio: new URL(antes).hostname, modo: this.modoQueVale() });
    return this.passo();
  }

  /** "Conferir agora" e "Tentar de novo". */
  conferir(): Promise<void> {
    this.forcar = true;
    return this.passo();
  }

  /** Um passo de cada vez: dois ao mesmo tempo ligariam dois contêineres. */
  passo(): Promise<void> {
    this.andando = this.andando.then(() => this.andar()).catch((erro: unknown) => {
      // Fechando, o banco já pode ter ido embora: não há onde anotar.
      if (this.parado) return;
      console.error("Falha no endereço próprio:", mensagem(erro));
      const andamento = andamentoGuardado(this.o.db);
      if (andamento) this.anotar(andamento, { fase: "falhou", texto: mensagem(erro) });
    });
    return this.andando;
  }

  private anotar(andamento: Andamento, mudanca: Partial<Andamento>): Andamento {
    const novo = { ...andamento, ...mudanca };
    // Um pedido mais novo chegou no meio: este andamento não vale mais.
    if (lerJsonDe<Pedido>(this.o.db, CHAVE_DO_PEDIDO)?.id === novo.pedidoId) gravar(this.o.db, CHAVE_DO_ANDAMENTO, JSON.stringify(novo));
    return novo;
  }

  private trocado(andamento: Andamento): boolean {
    return this.parado || lerJsonDe<Pedido>(this.o.db, CHAVE_DO_PEDIDO)?.id !== andamento.pedidoId;
  }

  private async andar(): Promise<void> {
    if (this.o.fixo) return;
    const pedido = lerJsonDe<Pedido>(this.o.db, CHAVE_DO_PEDIDO);
    if (!pedido) return;
    let andamento = andamentoGuardado(this.o.db);
    const forcado = this.forcar;
    this.forcar = false;

    if (andamento?.pedidoId !== pedido.id) {
      if (!pedido.dominio) return this.tirarDoAr(pedido);
      andamento = await this.comecar(pedido, pedido.dominio);
    }
    const { fase } = andamento;
    if (fase === "sem" || fase === "pronto") return;
    const esperando = fase === "esperando_dns" || fase === "dns_errado";
    // "ligando" aqui só acontece se o servidor reiniciou no meio.
    if (!esperando && fase !== "ligando" && !forcado) return;
    if (!forcado && andamento.conferidoEm) {
      const passou = Date.now() - Date.parse(andamento.conferidoEm);
      // Depois de meia hora esperando, olha com menos pressa.
      const devagar = Date.now() - Date.parse(andamento.pedidoEm) > 30 * 60_000;
      if (passou < this.tempos.entreConferencias * (devagar ? 12 : 1)) return;
    }
    if (andamento.modo === "tunel") return this.ligarTunel(andamento, forcado);
    return this.conferirDns(andamento);
  }

  private async comecar(pedido: Pedido, dominio: string): Promise<Andamento> {
    let andamento: Andamento = {
      pedidoId: pedido.id, fase: "esperando_dns", modo: pedido.modo, dominio, zona: zonaPeloNome(dominio),
      registros: [], encontrado: [], texto: "Começando a conferir.", conferidoEm: null, pedidoEm: new Date().toISOString(), semConfirmacaoDeFora: false,
    };
    andamento = this.anotar(andamento, {});
    if (pedido.modo === "tunel") return this.anotar(andamento, { fase: "ligando", texto: "Ligando o túnel." });
    const [ips, zona] = await Promise.all([this.o.rede.ipsDaMaquina(), this.o.rede.zona(dominio)]);
    if (!ips.v4 && !ips.v6) {
      return this.anotar(andamento, { fase: "falhou", zona, texto: "Não descobri o IP público desta máquina. Confira a internet, ou use o túnel da Cloudflare." });
    }
    return this.anotar(andamento, { zona, registros: registrosDe(dominio, zona, ips) });
  }

  private async conferirDns(andamento: Andamento): Promise<void> {
    const dominio = andamento.dominio!;
    if (!andamento.registros.length) {
      const ips = await this.o.rede.ipsDaMaquina();
      andamento = this.anotar(andamento, { registros: registrosDe(dominio, andamento.zona ?? zonaPeloNome(dominio), ips) });
    }
    const v4 = andamento.registros.find((r) => r.tipo === "A")?.valor;
    const v6 = andamento.registros.find((r) => r.tipo === "AAAA")?.valor;
    const { a, aaaa } = await this.o.rede.resolver(dominio);
    if (this.trocado(andamento)) return;
    const visto = { encontrado: [...a, ...aaaa], conferidoEm: new Date().toISOString() };
    const esperar = (fase: FaseDoEndereco, texto: string) => void this.anotar(andamento, { ...visto, fase, texto });

    if (!visto.encontrado.length) return esperar("esperando_dns", `Ainda não achei ${dominio}. Costuma levar alguns minutos.`);
    if (visto.encontrado.some(ehDaCloudflare)) {
      return esperar("dns_errado", "O domínio está passando pela Cloudflare. Na lista de DNS, clique na nuvem laranja para ela ficar cinza.");
    }
    const aErrado = a.find((ip) => ip !== v4);
    if (aErrado) return esperar("dns_errado", v4 ? `${dominio} aponta para ${aErrado}, e esta máquina é ${v4}. Troque o valor da linha.` : `Apague a linha A: esta máquina não tem IPv4 público.`);
    const aaaaErrado = aaaa.find((ip) => !v6 || !mesmoIp(ip, v6));
    if (aaaaErrado) return esperar("dns_errado", `Há uma linha AAAA apontando para ${aaaaErrado}. ${v6 ? "Troque pelo valor acima." : "Apague essa linha."}`);
    await this.ativar(this.anotar(andamento, { ...visto, fase: "ligando", texto: "O endereço já aponta para cá. Ligando o HTTPS." }));
  }

  private endereco(dominio: string): string {
    const porta = this.o.portaHttps ?? 443;
    return `https://${dominio}${porta === 443 ? "" : `:${porta}`}`;
  }

  private async ativar(andamento: Andamento): Promise<void> {
    const dominio = andamento.dominio!;
    const porta = this.o.portaHttps ?? 443;
    if (!(await this.o.web.disponivel())) {
      return this.falhar(andamento, "sem_docker", "É o Docker que roda o HTTPS, e ele não está instalado.");
    }
    // O pedido chega pelo servidor da frente já com este nome: a portaria precisa conhecê-lo antes da prova.
    this.o.publicar(this.endereco(dominio));
    try {
      await this.o.web.ligarHttps(dominio);
      const fim = Date.now() + this.tempos.esperarCertificado;
      for (;;) {
        const prova = await this.o.rede.provarHttps(dominio, porta, "127.0.0.1");
        if (prova === "ok") break;
        if (this.trocado(andamento)) return;
        const motivo = classificarRegistro(await this.o.web.registro());
        if (motivo) return this.falhar(andamento, motivo.fase, motivo.texto);
        if (Date.now() > fim) {
          // "outro": o certificado está certo e quem não respondeu foi o Timobot atrás dele.
          return prova === "outro"
            ? this.falhar(andamento, "falhou", "O HTTPS ligou, mas o Timobot não respondeu por ele. Tente de novo.")
            : this.falhar(andamento, "portas_fechadas", "O certificado não saiu. Quase sempre é a porta 80 ou a 443 fechada.");
        }
        await new Promise((r) => setTimeout(r, this.tempos.entreProvas));
      }
    } catch (erro) {
      return this.falhar(andamento, erro instanceof ErroDaWeb ? erro.fase : "falhou", mensagem(erro));
    }
    const deFora = await this.o.rede.provarHttps(dominio, porta);
    this.pronto(andamento, deFora !== "ok");
  }

  private async ligarTunel(andamento: Andamento, forcado: boolean): Promise<void> {
    const dominio = andamento.dominio!;
    if (!(await this.o.web.disponivel())) {
      return this.falhar(andamento, "sem_docker", "É o Docker que roda o túnel, e ele não está instalado.");
    }
    this.o.publicar(this.endereco(dominio));
    const esperandoRota = andamento.fase === "dns_errado" && (await this.o.web.ligado());
    try {
      if (!esperandoRota) await this.subir("tunel", dominio, true);
      const fim = Date.now() + (esperandoRota && !forcado ? 0 : Math.min(this.tempos.esperarCertificado, 45_000));
      let registro = "";
      for (;;) {
        if ((await this.o.rede.provarHttps(dominio, this.o.portaHttps ?? 443)) === "ok") return this.pronto(andamento, false);
        if (this.trocado(andamento)) return;
        registro = await this.o.web.registro();
        const motivo = classificarRegistro(registro);
        if (motivo?.fase === "falhou") return this.falhar(andamento, motivo.fase, motivo.texto);
        if (Date.now() >= fim) break;
        await new Promise((r) => setTimeout(r, this.tempos.entreProvas));
      }
      if (esperandoRota || /Registered tunnel connection/i.test(registro)) {
        this.anotar(andamento, {
          fase: "dns_errado",
          conferidoEm: new Date().toISOString(),
          texto: `O túnel ligou, mas ${dominio} ainda não chega aqui. No painel do túnel, aponte esse nome para http://localhost:${this.o.portaDoApp()}.`,
        });
        return;
      }
      return this.falhar(andamento, "falhou", "O túnel não conectou. Confira o código e a internet desta máquina.");
    } catch (erro) {
      return this.falhar(andamento, erro instanceof ErroDaWeb ? erro.fase : "falhou", mensagem(erro));
    }
  }

  private pronto(andamento: Andamento, semConfirmacaoDeFora: boolean): void {
    if (this.trocado(andamento)) return;
    transacao(this.o.db, () => {
      gravar(this.o.db, CHAVE_DO_ENDERECO, this.endereco(andamento.dominio!));
      gravar(this.o.db, CHAVE_DO_MODO, andamento.modo);
      const provado = ler(this.o.db, CHAVE_DO_TUNEL_NOVO);
      if (provado) gravar(this.o.db, CHAVE_DO_TUNEL, provado);
      apagar(this.o.db, CHAVE_DO_TUNEL_NOVO);
    });
    this.anotar(andamento, { fase: "pronto", semConfirmacaoDeFora, conferidoEm: new Date().toISOString(), texto: "" });
  }

  /** Falhou: nada fica aberto. Se já havia um domínio valendo, ele volta. */
  private async falhar(andamento: Andamento, fase: FaseDoEndereco, texto: string): Promise<void> {
    await this.o.web.desligar().catch(() => {});
    const antes = enderecoGuardado(this.o.db);
    this.o.publicar(antes);
    if (antes) {
      const nome = new URL(antes).hostname;
      const modo = this.modoQueVale();
      // O mesmo endereço, do mesmo jeito e com o mesmo código, acabou de falhar: religar daria no mesmo.
      if (nome !== andamento.dominio || modo !== andamento.modo || (modo === "tunel" && ler(this.o.db, CHAVE_DO_TUNEL_NOVO))) {
        await this.subir(modo, nome).catch((erro: unknown) => console.error("O endereço anterior não religou:", mensagem(erro)));
      }
    }
    this.anotar(andamento, { fase, texto, conferidoEm: new Date().toISOString() });
  }

  private async tirarDoAr(pedido: Pedido): Promise<void> {
    await this.o.web.desligar();
    this.o.publicar(null);
    apagar(this.o.db, CHAVE_DO_ENDERECO);
    apagar(this.o.db, CHAVE_DO_MODO);
    apagar(this.o.db, CHAVE_DO_TUNEL);
    apagar(this.o.db, CHAVE_DO_TUNEL_NOVO);
    gravar(this.o.db, CHAVE_DO_ANDAMENTO, JSON.stringify({
      pedidoId: pedido.id, fase: "sem", modo: "direto", dominio: null, zona: null, registros: [], encontrado: [], texto: "",
      conferidoEm: null, pedidoEm: new Date().toISOString(), semConfirmacaoDeFora: false,
    } satisfies Andamento));
  }
}

const mensagem = (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)).slice(0, 300);
