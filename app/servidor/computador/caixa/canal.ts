// Quadros em ordem de rede: tipo u8, fluxo u32 (ímpar no app, par no corpo), tamanho u32 e bytes.
// 1 abre (JSON), 2 dados, 3 fim de escrita, 4 cancela (erro UTF-8), 5 devolve crédito (u32).
// Cada sentido começa com 256 KiB. Só a leitura devolve crédito. Dados em blocos de até 32 KiB.
import { Duplex, type Readable, type Writable } from "node:stream";

const JANELA = 256 * 1024;
const BLOCO = 32 * 1024;
type Concluir = (erro?: Error | null) => void;
export type Abertura = { tipo: string; [chave: string]: unknown };

export class Canal {
  private fluxos = new Map<number, Fluxo>();
  private proximo: number;
  private resto = Buffer.alloc(0);
  private fechado = false;
  private saida: Writable;
  private receber: (fluxo: Fluxo, abertura: Abertura) => void;

  constructor(entrada: Readable, saida: Writable, receber: Canal["receber"], par = false) {
    this.proximo = par ? 2 : 1;
    this.saida = saida;
    this.receber = receber;
    entrada.on("data", (dados: Buffer) => {
      try { this.ler(dados); } catch { this.fechar(); }
    });
    for (const evento of ["error", "close", "end"]) entrada.once(evento, () => this.fechar());
    for (const evento of ["error", "close"]) saida.once(evento, () => this.fechar());
  }

  private registrar(id: number) {
    if (this.fechado) throw new Error("O computador desligou. Ligue de novo.");
    const fluxo = new Fluxo(this, id);
    this.fluxos.set(id, fluxo);
    fluxo.once("close", () => this.fluxos.delete(id));
    fluxo.on("error", () => {});
    return fluxo;
  }

  abrir(abertura: Abertura) {
    const dados = Buffer.from(JSON.stringify(abertura));
    if (dados.length > BLOCO) throw new Error("Pedido grande demais. Envie menos dados.");
    const id = this.proximo;
    this.proximo += 2;
    const fluxo = this.registrar(id);
    this.enviar(1, id, dados);
    return fluxo;
  }

  private ler(dados: Buffer) {
    const fila = this.resto.length ? Buffer.concat([this.resto, dados]) : dados;
    let i = 0;
    while (fila.length - i >= 9) {
      const tipo = fila[i], id = fila.readUInt32BE(i + 1), n = fila.readUInt32BE(i + 5);
      if (n > BLOCO) throw new Error("Quadro inválido.");
      if (fila.length - i < 9 + n) break;
      const parte = fila.subarray(i + 9, i + 9 + n);
      i += 9 + n;
      if (tipo === 1) {
        if (id % 2 === this.proximo % 2 || this.fluxos.has(id)) throw new Error("Fluxo inválido.");
        this.receber(this.registrar(id), JSON.parse(parte.toString()));
      } else {
        this.fluxos.get(id)?.receber(tipo, parte);
      }
    }
    this.resto = Buffer.from(fila.subarray(i));
  }

  enviar(tipo: number, id: number, dados: Buffer, concluir?: Concluir) {
    if (this.fechado) return concluir?.(new Error("O computador desligou."));
    const quadro = Buffer.allocUnsafe(9 + dados.length);
    quadro[0] = tipo;
    quadro.writeUInt32BE(id, 1);
    quadro.writeUInt32BE(dados.length, 5);
    dados.copy(quadro, 9);
    this.saida.write(quadro, concluir);
  }

  fechar() {
    if (this.fechado) return;
    this.fechado = true;
    for (const fluxo of this.fluxos.values()) fluxo.destroy(new Error("O computador desligou."));
    this.saida.end();
  }
}

export class Fluxo extends Duplex {
  readonly id: number;
  private canal: Canal;
  private livre = JANELA;
  private enviado = 0;
  private cancelado = false;
  private fim = false;
  private continuar?: () => void;
  private agendado = false;

  constructor(canal: Canal, id: number) {
    super({ highWaterMark: BLOCO, allowHalfOpen: true });
    this.canal = canal;
    this.id = id;
  }

  receber(tipo: number, parte: Buffer) {
    if (this.destroyed) return;
    if (tipo === 5) {
      this.enviado -= parte.readUInt32BE();
      if (this.enviado < 0) throw new Error("Crédito inválido.");
      this.continuar?.();
    } else if (tipo === 4) {
      this.cancelado = true;
      this.destroy(new Error(parte.toString() || "Fluxo interrompido."));
    } else if (tipo === 3) {
      this.fim = true;
      this.push(null);
    } else if (tipo === 2 && !this.fim && parte.length <= this.livre) {
      this.livre -= parte.length;
      this.push(parte);
      this._read();
    } else throw new Error("Quadro inválido.");
  }

  override _read() {
    if (this.agendado) return;
    this.agendado = true;
    setImmediate(() => {
      this.agendado = false;
      const credito = JANELA - this.livre - this.readableLength;
      if (!this.destroyed && !this.fim && credito >= BLOCO) {
        this.livre += credito;
        const dados = Buffer.alloc(4);
        dados.writeUInt32BE(credito);
        this.canal.enviar(5, this.id, dados);
      }
    });
  }

  override _write(dados: Buffer, _: BufferEncoding, concluir: Concluir) {
    let pos = 0;
    const enviar = (erro?: Error | null) => {
      this.continuar = undefined;
      if (erro || this.destroyed || pos === dados.length) return concluir(erro);
      if (this.enviado === JANELA) {
        this.continuar = enviar;
        return;
      }
      const parte = dados.subarray(pos, pos + Math.min(BLOCO, JANELA - this.enviado));
      this.enviado += parte.length;
      pos += parte.length;
      this.canal.enviar(2, this.id, parte, enviar);
    };
    enviar();
  }

  override _final(concluir: Concluir) {
    this.canal.enviar(3, this.id, Buffer.alloc(0), concluir);
  }

  override _destroy(erro: Error | null, concluir: Concluir) {
    if (!this.cancelado && !(this.fim && this.writableFinished)) {
      this.canal.enviar(4, this.id, Buffer.from(erro?.message ?? "").subarray(0, BLOCO));
    }
    this.continuar?.();
    concluir(erro);
  }
}
