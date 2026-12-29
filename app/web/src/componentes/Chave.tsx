import { Switch } from "radix-ui";
import "./Chave.css";

interface Props {
  ligada: boolean;
  aoMudar: (ligada: boolean) => void;
  rotulo?: string;
  desabilitada?: boolean;
  pequena?: boolean;
}

export function Chave({ ligada, aoMudar, rotulo, desabilitada = false, pequena = false }: Props) {
  return (
    <Switch.Root
      className={pequena ? "tb-chave tb-chave--pequena" : "tb-chave"}
      checked={ligada}
      onCheckedChange={aoMudar}
      disabled={desabilitada}
      aria-label={rotulo}
    >
      <Switch.Thumb className="tb-chave__bolinha" />
    </Switch.Root>
  );
}
