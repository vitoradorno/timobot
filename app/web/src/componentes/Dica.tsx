import type { ReactNode } from "react";
import { Tooltip } from "radix-ui";
import "./Dica.css";

export function ProvedorDicas({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={300} skipDelayDuration={250}>
      {children}
    </Tooltip.Provider>
  );
}

interface Props {
  texto: ReactNode;
  teclas?: string[];
  lado?: "top" | "right" | "bottom" | "left";
  alinhar?: "start" | "center" | "end";
  desativada?: boolean;
  children: ReactNode;
}

export function Dica({ texto, teclas, lado = "top", alinhar = "center", desativada = false, children }: Props) {
  if (desativada) return <>{children}</>;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={lado}
          align={alinhar}
          sideOffset={8}
          collisionPadding={10}
          className="tb-dica"
        >
          <span>{texto}</span>
          {teclas && teclas.length > 0 && (
            <span className="tb-dica__teclas">
              {teclas.map((t) => (
                <kbd key={t} className="tecla">
                  {t}
                </kbd>
              ))}
            </span>
          )}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
