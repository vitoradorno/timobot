/** Erros tratados na leitura de documentos: sempre viram `sem_previa` com mensagem clara em português. */

export class ErroDocumento extends Error {
  readonly codigo: "senha" | "antigo" | "seguranca" | "invalido" | "tempo";

  constructor(codigo: "senha" | "antigo" | "seguranca" | "invalido" | "tempo", motivo: string) {
    super(motivo);
    this.name = "ErroDocumento";
    this.codigo = codigo;
  }
}

export function motivoDeErro(erro: unknown, padrao = "Não foi possível ler este arquivo."): string {
  if (erro instanceof ErroDocumento) return erro.message;
  if (erro instanceof Error && erro.message.trim()) {
    const msg = erro.message.toLowerCase();
    if (msg.includes("password") || msg.includes("encrypted") || msg.includes("senha")) {
      return "Este arquivo tem senha.";
    }
  }
  return padrao;
}
