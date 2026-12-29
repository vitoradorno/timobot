import { useEffect, useRef, useState } from "react";
import { RotateCw, X } from "lucide-react";
import { IconeItem } from "@/componentes/IconeItem";
import { formatarTamanho } from "@/estado/util";
import { partesDoNome } from "./CampoMensagem.logica";
import { type Envio, GRANDE_DEMAIS, tentarDeNovo, tirarEnvio } from "./CampoMensagem.envios";

/** Fila de arquivos dentro do campo: uma linha só, que rola de lado, para vinte anexos não comerem a tela. */
export function BandejaDeAnexos({ envios }: { envios: Envio[] }) {
  const ref = useRef<HTMLUListElement>(null);
  const [sobra, setSobra] = useState({ antes: false, depois: false });
  const quantos = useRef(0);

  const medir = () => {
    const el = ref.current;
    if (!el) return;
    setSobra({ antes: el.scrollLeft > 2, depois: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // O arquivo que acabou de entrar fica à vista.
    if (envios.length > quantos.current) el.scrollTo({ left: el.scrollWidth });
    quantos.current = envios.length;
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, [envios.length]);

  return (
    <ul
      ref={ref}
      onScroll={medir}
      aria-label={envios.length === 1 ? "1 anexo" : `${envios.length} anexos`}
      className={["tb-bandeja", sobra.antes ? "tb-bandeja--antes" : "", sobra.depois ? "tb-bandeja--depois" : ""].join(" ")}
    >
      {envios.map((e) => (
        <FichaDeAnexo key={e.chave} envio={e} />
      ))}
    </ul>
  );
}

function FichaDeAnexo({ envio }: { envio: Envio }) {
  const subindo = !envio.anexo && !envio.erro;
  const porcento = Math.round(envio.andamento * 100);
  const podeRepetir = !!envio.erro && envio.erro !== GRANDE_DEMAIS;
  const [inicio, fim] = partesDoNome(envio.nome);
  const classe = [
    "tb-anexo",
    envio.previa ? "tb-anexo--imagem" : "tb-anexo--arquivo",
    subindo ? "tb-anexo--subindo" : "",
    envio.erro ? "tb-anexo--erro" : "",
  ].join(" ");

  return (
    <li className={classe} title={envio.erro ? `${envio.nome}: ${envio.erro}` : envio.nome}>
      {envio.previa ? (
        <>
          <img src={envio.previa} alt={envio.nome} />
          {subindo && <span className="tb-anexo__trilho" style={{ "--andamento": envio.andamento } as React.CSSProperties} />}
          {envio.erro &&
            (podeRepetir ? (
              <button type="button" className="tb-anexo__repetir" aria-label={`Enviar ${envio.nome} de novo`} onClick={() => tentarDeNovo(envio.chave)}>
                <RotateCw size={16} />
              </button>
            ) : (
              <span className="tb-anexo__grande">25 MB+</span>
            ))}
        </>
      ) : (
        <>
          <span className="tb-anexo__icone">
            <IconeItem tipo="arquivo" nome={envio.nome} tamanho={18} />
          </span>
          <span className="tb-anexo__textos">
            <span className="tb-anexo__nome">
              <span className="tb-anexo__inicio">{inicio}</span>
              <span>{fim}</span>
            </span>
            {envio.erro ? (
              podeRepetir ? (
                <button type="button" className="tb-anexo__meta tb-anexo__meta--erro" onClick={() => tentarDeNovo(envio.chave)}>
                  {envio.erro}. Tentar de novo
                </button>
              ) : (
                <span className="tb-anexo__meta tb-anexo__meta--erro">{envio.erro}</span>
              )
            ) : (
              <span className="tb-anexo__meta">{subindo ? `Enviando ${porcento}%` : formatarTamanho(envio.tamanho)}</span>
            )}
          </span>
          {subindo && <span className="tb-anexo__trilho" style={{ "--andamento": envio.andamento } as React.CSSProperties} />}
        </>
      )}
      {subindo && envio.previa && <span className="sr-only">Enviando {porcento}%</span>}
      {envio.erro && <span className="sr-only">{envio.erro}</span>}
      <button type="button" className="tb-anexo__tirar" aria-label={`Remover ${envio.nome}`} onClick={() => tirarEnvio(envio.chave)}>
        <X size={12} strokeWidth={2.4} />
      </button>
    </li>
  );
}
