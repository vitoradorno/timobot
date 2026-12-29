import type {
  Comeco,
  Conta,
  ContaDaInstalacao,
  Convite,
  ConvitePublico,
  Espaco,
  Inicio,
  LinhaAuditoria,
  Membro,
  Papel,
  SaudeDaInstalacao,
  SessaoAberta,
} from "@comum/contas";
import type { EstadoDaCaixa } from "@comum/computador";
import { comCorpo, pedirCentral, pedirCentralAberta } from "./api";

export interface DadosDaPrimeiraConta {
  nome: string;
  email: string;
  senha: string;
  codigo?: string;
}

export interface MudancasDaConta {
  nome?: string;
  cor?: string;
  email?: string;
  senhaAtual?: string;
}

const e = encodeURIComponent;

/** O que é da instalação inteira. Contrato em docs/3-construcao/contrato.md. */
export const central = {
  inicio: () => pedirCentralAberta<Inicio>("/inicio"),
  configurar: (dados: DadosDaPrimeiraConta) => pedirCentralAberta<Inicio>("/configurar", comCorpo("POST", dados)),
  entrar: (dados: { email: string; senha: string; lembrar: boolean }) =>
    pedirCentralAberta<Inicio>("/entrar", comCorpo("POST", dados)),
  sair: () => pedirCentralAberta<void>("/sair", { method: "POST" }),

  convite: (codigo: string) => pedirCentralAberta<ConvitePublico>(`/convites/${e(codigo)}`),
  aceitarConvite: (codigo: string, dados: { nome?: string; email?: string; senha?: string }) =>
    pedirCentralAberta<Inicio>(`/convites/${e(codigo)}/aceitar`, comCorpo("POST", dados)),
  pedidoDeSenha: (codigo: string) => pedirCentralAberta<{ nome: string; email: string }>(`/redefinir/${e(codigo)}`),
  redefinir: (codigo: string, senha: string) =>
    pedirCentralAberta<Inicio>(`/redefinir/${e(codigo)}`, comCorpo("POST", { senha })),

  mudarConta: (dados: MudancasDaConta) => pedirCentral<Conta>("/conta", comCorpo("PATCH", dados)),
  enviarFoto: (foto: Blob) =>
    pedirCentral<void>("/conta/foto", { method: "PUT", body: foto, headers: { "Content-Type": foto.type } }),
  tirarFoto: () => pedirCentral<void>("/conta/foto", { method: "DELETE" }),
  trocarSenha: (atual: string, nova: string) => pedirCentral<void>("/conta/senha", comCorpo("POST", { atual, nova })),
  sessoes: () => pedirCentral<SessaoAberta[]>("/conta/sessoes"),
  encerrarSessao: (id: string) => pedirCentral<void>(`/conta/sessoes/${e(id)}`, { method: "DELETE" }),
  encerrarOutrasSessoes: () => pedirCentral<void>("/conta/sessoes", { method: "DELETE" }),
  guardarComeco: (dados: Partial<Comeco>) => pedirCentral<Comeco>("/conta/comeco", comCorpo("PATCH", dados)),

  criarEspaco: (dados: { nome: string; cor: string }) => pedirCentral<Espaco>("/espacos", comCorpo("POST", dados)),
  mudarEspaco: (id: string, dados: { nome?: string; cor?: string }) =>
    pedirCentral<Espaco>(`/espacos/${e(id)}`, comCorpo("PATCH", dados)),
  apagarEspaco: (id: string, nome: string) => pedirCentral<void>(`/espacos/${e(id)}`, comCorpo("DELETE", { nome })),
  pessoas: (espacoId: string) => pedirCentral<Membro[]>(`/espacos/${e(espacoId)}/pessoas`),
  mudarPapel: (espacoId: string, contaId: string, papel: Papel) =>
    pedirCentral<void>(`/espacos/${e(espacoId)}/pessoas/${e(contaId)}`, comCorpo("PATCH", { papel })),
  tirarPessoa: (espacoId: string, contaId: string) =>
    pedirCentral<void>(`/espacos/${e(espacoId)}/pessoas/${e(contaId)}`, { method: "DELETE" }),
  convites: (espacoId: string) => pedirCentral<Convite[]>(`/espacos/${e(espacoId)}/convites`),
  convidar: (espacoId: string, dados: { papel: Papel; email?: string; dias: number }) =>
    pedirCentral<Convite>(`/espacos/${e(espacoId)}/convites`, comCorpo("POST", dados)),
  cancelarConvite: (espacoId: string, conviteId: string) =>
    pedirCentral<void>(`/espacos/${e(espacoId)}/convites/${e(conviteId)}`, { method: "DELETE" }),

  instalacao: () => pedirCentral<SaudeDaInstalacao>("/instalacao"),
  mudarInstalacao: (nome: string) => pedirCentral<void>("/instalacao", comCorpo("PATCH", { nome })),
  contas: () => pedirCentral<ContaDaInstalacao[]>("/instalacao/contas"),
  suspender: (contaId: string, suspensa: boolean) =>
    pedirCentral<void>(`/instalacao/contas/${e(contaId)}`, comCorpo("PATCH", { suspensa })),
  linkDeSenha: (contaId: string) =>
    pedirCentral<{ endereco: string; expiraEm: string }>(`/instalacao/contas/${e(contaId)}/link-de-senha`, { method: "POST" }),
  auditoria: (antes?: string) =>
    pedirCentral<LinhaAuditoria[]>(`/instalacao/auditoria${antes ? `?antes=${e(antes)}` : ""}`),
  computador: () => pedirCentral<EstadoDaCaixa>("/instalacao/computador"),
  prepararComputador: () => pedirCentral<EstadoDaCaixa>("/instalacao/computador/preparar", { method: "POST" }),
};
