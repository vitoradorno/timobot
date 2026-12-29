import { useState, type ReactNode } from "react";
import { DropdownMenu } from "radix-ui";
import { Check, CircleHelp, LayoutGrid, LogOut, Plus, Settings } from "lucide-react";
import { useConta } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { irPara } from "@/estado/rota";
import { abrirAjuda } from "@/telas/ajuda/rota";
import { ID_TELA_BIBLIOTECA } from "@/telas/VisorPagina.biblioteca";
import { SeloDoEspaco } from "./AvatarPessoa";
import { CriarEspaco } from "./CriarEspaco";
import "@/componentes/Menu.css";
import "./BlocoDaPessoa.css";

/** Trocar de espaço, criar um do time, ajustes e sair. O gatilho é quem chama que desenha. */
export function MenuDeEspacos({ gatilho, lado = "top" }: { gatilho: ReactNode; lado?: "top" | "right" }) {
  const espacos = useConta((s) => s.inicio?.espacos ?? VAZIO);
  const aberto = useConta((s) => s.espacoAbertoId);
  const sair = useConta((s) => s.sair);
  const [criando, setCriando] = useState(false);

  const deixar = () =>
    sair().catch((e: Error) => useLoja.getState().notificar("Não deu para sair", e.message));

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>{gatilho}</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="tb-menu__conteudo tb-espacos" side={lado} align={lado === "top" ? "start" : "end"} sideOffset={8} collisionPadding={10}>
            <DropdownMenu.RadioGroup
              className="tb-espacos__lista rolavel"
              aria-label="Seus espaços"
              value={aberto ?? ""}
              onValueChange={(espacoId) => irPara({ tela: "espaco", espacoId, conversaId: null })}
            >
              {espacos.map((e) => (
                <DropdownMenu.RadioItem key={e.id} value={e.id} className="tb-menu__item tb-espacos__item">
                  <SeloDoEspaco nome={e.nome} cor={e.cor} />
                  <span className="tb-menu__rotulo" title={e.nome}>
                    {e.nome}
                  </span>
                  {e.id === aberto ? (
                    <Check size={15} className="tb-espacos__atual" />
                  ) : (
                    e.naoLidas > 0 && (
                      <span className="tb-espacos__conta">
                        {e.naoLidas > 99 ? "99+" : e.naoLidas}
                        <span className="sr-only"> não lidas</span>
                      </span>
                    )
                  )}
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
            <DropdownMenu.Item className="tb-menu__item tb-espacos__item" onSelect={() => setCriando(true)}>
              <span className="tb-espacos__mais">
                <Plus size={14} />
              </span>
              <span className="tb-menu__rotulo">Criar espaço do time</span>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="tb-menu__divisor" />
            <DropdownMenu.Item className="tb-menu__item" onSelect={() => useLoja.getState().abrirVisorItem(ID_TELA_BIBLIOTECA)}>
              <span className="tb-menu__icone">
                <LayoutGrid size={15} />
              </span>
              <span className="tb-menu__rotulo">Biblioteca</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className="tb-menu__item" onSelect={() => useLoja.setState({ modalConfiguracoes: "geral" })}>
              <span className="tb-menu__icone">
                <Settings size={15} />
              </span>
              <span className="tb-menu__rotulo">Configurações</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className="tb-menu__item" onSelect={() => abrirAjuda()}>
              <span className="tb-menu__icone">
                <CircleHelp size={15} />
              </span>
              <span className="tb-menu__rotulo">Ajuda</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className="tb-menu__item" onSelect={() => void deixar()}>
              <span className="tb-menu__icone">
                <LogOut size={15} />
              </span>
              <span className="tb-menu__rotulo">Sair</span>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {criando && <CriarEspaco aoFechar={() => setCriando(false)} />}
    </>
  );
}

const VAZIO: never[] = [];
