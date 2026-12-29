import { CabecaDaEntrada } from "./Entrada";
import { BotaoGrande, RostoDoTimo } from "./pecas";

export function EsqueletoDaEntrada() {
  return (
    <div className="tb-ent__esqueleto" role="status">
      <i />
      <i />
      <i />
      <i />
      <span className="sr-only">Abrindo o link</span>
    </div>
  );
}

export function SemResposta({ aoTentar }: { aoTentar: () => void }) {
  return (
    <>
      <CabecaDaEntrada rosto={<RostoDoTimo humor="triste" />} titulo="O Timobot não respondeu">
        Ele pode estar desligado ou ainda subindo. Seu link continua valendo.
      </CabecaDaEntrada>
      <BotaoGrande type="button" aoClicar={aoTentar}>
        Tentar de novo
      </BotaoGrande>
    </>
  );
}
