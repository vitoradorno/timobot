import type { ReactNode } from "react";
import { ContextMenu } from "radix-ui";
import { Check, ChevronRight } from "lucide-react";
import type { ItemMenu } from "./Menu";
import "./Menu.css";

interface Props {
  itens: ItemMenu[];
  children: ReactNode;
}

function renderizarItensContexto(itens: ItemMenu[]) {
  return itens.map((item, idx) => {
    if (item.tipo === "divisor") {
      return <ContextMenu.Separator key={`cdiv-${idx}`} className="tb-menu__divisor" />;
    }
    if (item.subitens && item.subitens.length > 0) {
      return (
        <ContextMenu.Sub key={`${item.rotulo}-${idx}`}>
          <ContextMenu.SubTrigger className="tb-menu__item" disabled={item.desabilitado}>
            {item.icone && <span className="tb-menu__icone">{item.icone}</span>}
            <span className="tb-menu__rotulo">{item.rotulo}</span>
            <ChevronRight size={14} className="tb-menu__seta" />
          </ContextMenu.SubTrigger>
          <ContextMenu.Portal>
            <ContextMenu.SubContent className="tb-menu__conteudo" sideOffset={6}>
              {renderizarItensContexto(item.subitens)}
            </ContextMenu.SubContent>
          </ContextMenu.Portal>
        </ContextMenu.Sub>
      );
    }
    return (
      <ContextMenu.Item
        key={`${item.rotulo}-${idx}`}
        disabled={item.desabilitado}
        onSelect={() => item.aoClicar?.()}
        className={["tb-menu__item", item.perigo ? "tb-menu__item--perigo" : ""].filter(Boolean).join(" ")}
      >
        {item.icone && <span className="tb-menu__icone">{item.icone}</span>}
        <span className="tb-menu__rotulo">{item.rotulo}</span>
        {item.direita && <span className="tb-menu__direita">{item.direita}</span>}
        {item.marcado && <Check size={14} className="tb-menu__check" />}
      </ContextMenu.Item>
    );
  });
}

export function MenuDeContexto({ itens, children }: Props) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="tb-menu__conteudo" collisionPadding={10}>
          {renderizarItensContexto(itens)}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
