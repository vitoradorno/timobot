import type { ComponentProps, ReactNode } from "react";
import { DropdownMenu } from "radix-ui";
import { Check, ChevronRight } from "lucide-react";
import { Dica } from "./Dica";
import "./Menu.css";

export type ItemMenu =
  | { tipo: "divisor" }
  | {
      tipo?: "item";
      rotulo: string;
      icone?: ReactNode;
      direita?: ReactNode;
      perigo?: boolean;
      marcado?: boolean;
      desabilitado?: boolean;
      aoClicar?: () => void;
      subitens?: ItemMenu[];
    };

interface Props {
  gatilho: ReactNode;
  itens: ItemMenu[];
  alinhar?: "start" | "center" | "end";
  lado?: "top" | "right" | "bottom" | "left";
  distancia?: number;
  largura?: number;
  topo?: ReactNode;
  /** dica do gatilho, quando ele é só um ícone */
  dica?: Omit<ComponentProps<typeof Dica>, "children">;
  /** abre já no primeiro item, mesmo quando foi o mouse que abriu */
  focarPrimeiro?: boolean;
}

function renderizarItens(itens: ItemMenu[]) {
  return itens.map((item, idx) => {
    if (item.tipo === "divisor") {
      return <DropdownMenu.Separator key={`div-${idx}`} className="tb-menu__divisor" />;
    }
    if (item.subitens && item.subitens.length > 0) {
      return (
        <DropdownMenu.Sub key={`${item.rotulo}-${idx}`}>
          <DropdownMenu.SubTrigger className="tb-menu__item" disabled={item.desabilitado}>
            {item.icone && <span className="tb-menu__icone">{item.icone}</span>}
            <span className="tb-menu__rotulo">{item.rotulo}</span>
            <ChevronRight size={14} className="tb-menu__seta" />
          </DropdownMenu.SubTrigger>
          <DropdownMenu.Portal>
            <DropdownMenu.SubContent className="tb-menu__conteudo" sideOffset={6} alignOffset={-4}>
              {renderizarItens(item.subitens)}
            </DropdownMenu.SubContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Sub>
      );
    }
    return (
      <DropdownMenu.Item
        key={`${item.rotulo}-${idx}`}
        disabled={item.desabilitado}
        onSelect={() => item.aoClicar?.()}
        className={["tb-menu__item", item.perigo ? "tb-menu__item--perigo" : ""].filter(Boolean).join(" ")}
      >
        {item.icone && <span className="tb-menu__icone">{item.icone}</span>}
        <span className="tb-menu__rotulo">{item.rotulo}</span>
        {item.direita && <span className="tb-menu__direita">{item.direita}</span>}
        {item.marcado && <Check size={14} className="tb-menu__check" />}
      </DropdownMenu.Item>
    );
  });
}

// Depois do foco que o menu dá a si mesmo ao abrir.
function focarOPrimeiro(menu: HTMLDivElement | null) {
  if (menu) window.setTimeout(() => menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus(), 0);
}

export function Menu({ gatilho, itens, alinhar = "start", lado = "bottom", distancia = 6, largura, topo, dica, focarPrimeiro = false }: Props) {
  const botao = <DropdownMenu.Trigger asChild>{gatilho}</DropdownMenu.Trigger>;
  return (
    <DropdownMenu.Root>
      {dica ? <Dica {...dica}>{botao}</Dica> : botao}
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          ref={focarPrimeiro ? focarOPrimeiro : undefined}
          className="tb-menu__conteudo"
          align={alinhar}
          side={lado}
          sideOffset={distancia}
          collisionPadding={10}
          style={largura ? { minWidth: largura } : undefined}
        >
          {topo && <div className="tb-menu__topo">{topo}</div>}
          {renderizarItens(itens)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
