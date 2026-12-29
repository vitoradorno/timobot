// Adaptado de OpenMausBot (Apache-2.0): src/components/ProviderIcons.tsx
import { Cpu } from "lucide-react";
import type { ProvedorIa } from "@comum/ia";
import type { MotorId } from "@comum/tipos";
import { MARCAS_DE_IA } from "./marcasDeIa";
import type { Fonte } from "./regras";

const DO_MOTOR: Partial<Record<MotorId, string>> = { claude: "claude", codex: "openai", antigravity: "antigravity" };
const DO_PROVEDOR: Partial<Record<ProvedorIa, string>> = { anthropic: "claude", openai: "openai", gemini: "google", openrouter: "openrouter" };

/** O desenho de quem faz a IA. Chave compatível e modelo local não têm um: aparece um chip. */
export function MarcaDaIa({ fonte, motor, tamanho = 15 }: { fonte: Fonte | null; motor: MotorId; tamanho?: number }) {
  const marca = MARCAS_DE_IA[(fonte?.chave ? DO_PROVEDOR[fonte.chave.provedor] : DO_MOTOR[motor]) ?? ""];
  if (!marca) return <Cpu size={tamanho} aria-hidden="true" />;
  return (
    <svg width={tamanho} height={tamanho} viewBox={marca.caixa} fill={marca.cor ?? "currentColor"} aria-hidden="true">
      {marca.caminhos.map((d) => (
        <path key={d.slice(0, 24)} d={d} fillRule="evenodd" />
      ))}
    </svg>
  );
}
