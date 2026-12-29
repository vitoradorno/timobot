import type { ReactNode } from "react";
import { BarChart2, Bell, Bot, BrainCircuit, MessageSquare, Settings, ShieldCheck, User, Vault, type LucideIcon } from "lucide-react";
import { Building2, Server, Users } from "lucide-react";
import type { Papel } from "@comum/contas";
import { AbaAvisos } from "./AbaAvisos";
import { Smartphone } from "lucide-react";
import { AbaCelular } from "../celular/AbaCelular";
import { AbaBot } from "./AbaBot";
import { AbaCanais } from "./AbaCanais";
import { AbaCofre } from "./AbaCofre";
import { AbaConta } from "@/telas/equipe/AbaConta";
import { AbaEquipe } from "@/telas/equipe/AbaEquipe";
import { AbaEspaco } from "@/telas/equipe/AbaEspaco";
import { AbaInstalacao } from "@/telas/equipe/AbaInstalacao";
import { AbaGeral } from "./AbaGeral";
import { AbaIa } from "./AbaIa";
import { AbaPermissoes } from "./AbaPermissoes";
import { AbaUso } from "./AbaUso";

export type GrupoDeAjustes = "Você" | "Espaço" | "Instalação";

export interface AbaDeAjuste {
  /** o mesmo que se põe em `modalConfiguracoes` para abrir a janela nela */
  id: string;
  rotulo: string;
  icone: LucideIcon;
  /** título do grupo na lista da esquerda */
  grupo: GrupoDeAjustes;
  /** papel mínimo para a aba aparecer; sem nada, todo mundo vê */
  papel?: Papel;
  /** só para quem cuida da instalação inteira */
  soAdministra?: boolean;
  Componente: () => ReactNode;
}

/** A ordem dos grupos na lista; grupo sem aba visível não aparece. */
export const GRUPOS: GrupoDeAjustes[] = ["Você", "Espaço", "Instalação"];

/** Aba nova: um arquivo `Aba<Nome>.tsx` e uma linha aqui. */
export const ABAS: AbaDeAjuste[] = [
  { id: "geral", rotulo: "Geral", icone: Settings, grupo: "Você", Componente: AbaGeral },
  { id: "avisos", rotulo: "Avisos", icone: Bell, grupo: "Você", Componente: AbaAvisos },
  { id: "celular", rotulo: "Usar no celular", icone: Smartphone, grupo: "Você", Componente: AbaCelular },
  { id: "conta", rotulo: "Conta", icone: User, grupo: "Você", Componente: AbaConta },
  { id: "equipe", rotulo: "Equipe", icone: Users, grupo: "Espaço", Componente: AbaEquipe },
  { id: "espaco", rotulo: "Este espaço", icone: Building2, grupo: "Espaço", Componente: AbaEspaco },
  { id: "ia", rotulo: "Inteligência", icone: BrainCircuit, grupo: "Espaço", Componente: AbaIa },
  { id: "uso", rotulo: "Uso", icone: BarChart2, grupo: "Espaço", Componente: AbaUso },
  { id: "bot", rotulo: "Bot", icone: Bot, grupo: "Espaço", Componente: AbaBot },
  { id: "permissoes", rotulo: "Permissões", icone: ShieldCheck, grupo: "Espaço", papel: "admin", Componente: AbaPermissoes },
  { id: "cofre", rotulo: "Cofre", icone: Vault, grupo: "Espaço", papel: "admin", Componente: AbaCofre },
  { id: "canais", rotulo: "Canais", icone: MessageSquare, grupo: "Espaço", papel: "admin", Componente: AbaCanais },
  { id: "instalacao", rotulo: "Instalação", icone: Server, grupo: "Instalação", soAdministra: true, Componente: AbaInstalacao },
];
