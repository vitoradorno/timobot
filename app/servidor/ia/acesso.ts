import path from "node:path";
import type { ChaveIa } from "../../compartilhado/ia.ts";
import type { EstadoMotor, MotorId } from "../../compartilhado/tipos.ts";
import type { ConfigServidor } from "../config.ts";
import type { RepoChaves } from "../dados/chaves.ts";
import { modeloPadraoDoProvedor } from "../motores/api/modelos.ts";
import type { Credencial } from "../motores/tipos.ts";

export type Acesso = { credencial: Credencial; fonte: Credencial["tipo"]; modelo: string | null };
export type ResultadoAcesso = Acesso | { falta: string };

export function chavePara(motor: MotorId, modelo: string | null, chaves: ChaveIa[]): ChaveIa | undefined {
  return chaves.find((c) => c.estado === "ok" && (
    (motor === "claude" && c.provedor === "anthropic") ||
    (motor === "codex" && c.provedor === "openai") ||
    (motor === "api" && (!modelo || (modelo.startsWith(c.id + "/") && modelo.length > c.id.length + 1)))
  ));
}

export function acessoPara(
  motor: MotorId, modelo: string | null, config: ConfigServidor, repo: RepoChaves, estado?: EstadoMotor,
): ResultadoAcesso {
  if (motor === "simulado" && config.simuladoHabilitado) {
    return { credencial: { tipo: "conta" }, fonte: "conta", modelo };
  }
  if (motor !== "api" && estado && !estado.instalado) return { falta: estado.ajuda ?? "Esta IA não está instalada." };
  const c = chavePara(motor, modelo, repo.listar());
  // Antes da primeira detecção, só o espaço pessoal autorizado pode tentar o programa da máquina.
  if (config.contaDaMaquina && motor !== "api" && motor !== "simulado" &&
      (estado ? estado.fonte === "conta" && estado.conectado : !c)) {
    return { credencial: { tipo: "conta" }, fonte: "conta", modelo };
  }
  if (!c) {
    if (motor === "antigravity") return { falta: estado?.ajuda ?? "O Antigravity só funciona no espaço pessoal de quem administra a instalação." };
    return { falta: estado?.ajuda ?? "Falta uma chave para esta IA. Confira as chaves nos ajustes do espaço." };
  }
  return {
    fonte: "chave",
    modelo: motor === "api" ? modelo?.slice(c.id.length + 1) || c.modeloPadrao || modeloPadraoDoProvedor(c.provedor) : modelo,
    credencial: {
      tipo: "chave", id: c.id, provedor: c.provedor, endereco: c.endereco,
      chave: repo.valorInterno(c.id), pasta: path.resolve(config.pastaDados, "ia", motor + "-" + c.id),
    },
  };
}

export type EstadoComEntrada = EstadoMotor & { entrar?: "google" | null; experimental?: boolean };

export function estadoDoEspaco(e: EstadoMotor, conta: boolean, chaves: ChaveIa[]): EstadoComEntrada {
  if (e.id === "simulado") return e;
  if (e.id === "antigravity") {
    const entrar = conta && e.instalado && !e.conectado ? "google" : null;
    return {
      ...e, experimental: true, entrar,
      conectado: conta && e.conectado, fonte: conta && e.conectado ? "conta" : null,
      ajuda: !conta ? "Disponível só no espaço pessoal de quem administra a instalação."
        : entrar ? "Entre com o Google para usar o Antigravity." : e.ajuda,
    };
  }
  const chave = chavePara(e.id, null, chaves);
  if (e.id === "api") {
    return {
      ...e, conectado: !!chave, fonte: chave ? "chave" : null, ajuda: chave ? null : e.ajuda,
      modelos: chaves.filter((c) => c.estado === "ok").flatMap((c) =>
        c.modelos.map((m) => ({ ...m, id: c.id + "/" + m.id, descricao: c.nome }))),
    };
  }
  const fonte = !e.instalado ? null : conta && e.conectado ? "conta" : chave ? "chave" : null;
  const empresa = e.id === "claude" ? "Anthropic" : "OpenAI";
  const ajuda = !e.instalado ? "Este programa não está instalado. Você pode usar uma chave de API nos ajustes."
    : conta ? e.ajuda : `Adicione uma chave da ${empresa} nos ajustes do espaço.`;
  return { ...e, conectado: !!fonte, fonte, ajuda: fonte ? null : ajuda };
}
