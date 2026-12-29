import { Select } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import "./Selecao.css";

export interface OpcaoSelecao {
  valor: string;
  rotulo: string;
  descricao?: string;
}

interface Props {
  valor: string;
  opcoes: OpcaoSelecao[];
  aoMudar: (valor: string) => void;
  placeholder?: string;
  rotulo?: string;
  desabilitado?: boolean;
  className?: string;
}

export function Selecao({ valor, opcoes, aoMudar, placeholder = "Escolher", rotulo, desabilitado, className = "" }: Props) {
  return (
    <Select.Root value={valor} onValueChange={aoMudar} disabled={desabilitado}>
      <Select.Trigger aria-label={rotulo} className={["tb-selecao__gatilho", className].filter(Boolean).join(" ")}>
        <Select.Value placeholder={placeholder} />
        <Select.Icon className="tb-selecao__seta">
          <ChevronDown size={14} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="tb-selecao__conteudo" position="popper" sideOffset={6} collisionPadding={10}>
          <Select.Viewport className="tb-selecao__lista">
            {opcoes.map((op) => (
              <Select.Item key={op.valor} value={op.valor} className="tb-selecao__item">
                <div className="tb-selecao__textos">
                  <Select.ItemText>{op.rotulo}</Select.ItemText>
                  {op.descricao && <span className="tb-selecao__desc">{op.descricao}</span>}
                </div>
                <Select.ItemIndicator className="tb-selecao__check">
                  <Check size={14} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
