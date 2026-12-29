// O que se pergunta antes de abrir para a internet: o domínio, e a conferência de quem entra e da cópia.
import { useRef, useState, type FormEvent } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { TAMANHO_MINIMO_SENHA } from "@comum/contas";
import type { EstadoDoEndereco, ModoDoEndereco, PedidoDeEndereco } from "@comum/instalacao";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { instalacao } from "@/estado/instalacao";
import { vistoHa } from "../papeis";
import { Erro } from "../pecas";
import { useEscDeDentro } from "../useEscDeDentro";

interface Props {
  estado: EstadoDoEndereco;
  modo: ModoDoEndereco;
  ocupado: boolean;
  erro: string | null;
  aoMudarModo: (modo: ModoDoEndereco) => void;
  aoPedir: (pedido: PedidoDeEndereco) => unknown;
  aoFechar: () => void;
}

export function FormularioEndereco({ estado, modo, ocupado, erro, aoMudarModo, aoPedir, aoFechar }: Props) {
  const [dominio, setDominio] = useState(estado.dominio ?? "");
  const [codigo, setCodigo] = useState("");
  const [faltou, setFaltou] = useState<string | null>(null);
  const tunel = modo === "tunel";
  const formulario = useRef<HTMLFormElement>(null);

  useEscDeDentro(formulario, aoFechar);

  const enviar = (ev: FormEvent) => {
    ev.preventDefault();
    if (!dominio.trim()) return setFaltou("Escreva o endereço que o time vai usar.");
    if (tunel && !codigo.trim() && !estado.temCodigoDoTunel) return setFaltou("Cole o código do túnel.");
    setFaltou(null);
    void aoPedir({ dominio, modo, codigo: tunel && codigo.trim() ? codigo : undefined });
  };

  return (
    <form
      ref={formulario}
      className="tb-end"
      onSubmit={enviar}
      noValidate
    >
      <label className="tb-end__campo">
        <span>Seu endereço</span>
        <Campo
          autoFocus
          value={dominio}
          onChange={(ev) => setDominio(ev.target.value)}
          placeholder="bots.suaempresa.com.br"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode="url"
          maxLength={253}
          aria-invalid={Boolean(faltou && !dominio.trim())}
        />
        <small>Pode ser um começo novo de um domínio que você já tem, como “bots.”.</small>
      </label>

      {tunel && (
        <>
          <ol className="tb-end__passos">
            <li>
              Em{" "}
              <a href="https://one.dash.cloudflare.com" target="_blank" rel="noreferrer">
                one.dash.cloudflare.com
              </a>
              , abra Networks, depois Tunnels, e crie um túnel do tipo Cloudflared.
            </li>
            <li>Dê um nome a ele e copie o comando que aparece.</li>
            <li>
              No nome público do túnel, ponha o seu endereço e o serviço HTTP <code>localhost:{estado.porta}</code>.
            </li>
          </ol>
          <label className="tb-end__campo">
            <span>Código do túnel</span>
            <Campo
              type="password"
              value={codigo}
              onChange={(ev) => setCodigo(ev.target.value)}
              placeholder={estado.temCodigoDoTunel ? "Já guardado. Cole outro só para trocar." : "Cole aqui o comando inteiro"}
              autoComplete="off"
              spellCheck={false}
            />
            <small>Fica guardado cifrado nesta máquina.</small>
          </label>
        </>
      )}

      <Conferencia estado={estado} />

      <Erro>{faltou ?? erro}</Erro>
      <div className="tb-end__botoes">
        <Botao variante="primario" type="submit" disabled={ocupado}>
          {ocupado ? "Um momento" : "Continuar"}
        </Botao>
        <Botao variante="fantasma" onClick={aoFechar}>
          Cancelar
        </Botao>
      </div>
      <button type="button" className="tb-end__outro" onClick={() => aoMudarModo(tunel ? "direto" : "tunel")}>
        {tunel ? "Voltar ao jeito comum, apontando o DNS para esta máquina" : "Sem porta aberta? Use o túnel da Cloudflare"}
      </button>
    </form>
  );
}

function Conferencia({ estado }: { estado: EstadoDoEndereco }) {
  const { contas, ultimaCopia } = estado.conferencia;
  const [copia, setCopia] = useState(ultimaCopia);
  const [copiando, setCopiando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  const copiarAgora = async () => {
    setCopiando(true);
    setFalha(null);
    try {
      const nova = await instalacao.fazerCopia();
      setCopia(nova.copias[0]?.criadaEm ?? null);
    } catch (e) {
      setFalha((e as Error).message);
    } finally {
      setCopiando(false);
    }
  };

  return (
    <div className="tb-end__conferencia">
      <strong>Antes de abrir para a internet</strong>
      <ul>
        <li>
          <Check size={15} aria-hidden="true" />
          {contas === 1 ? "Só uma pessoa tem conta." : `${contas} pessoas têm conta. Confira a lista em Contas, abaixo.`}
        </li>
        <li>
          <Check size={15} aria-hidden="true" />
          Toda senha tem pelo menos {TAMANHO_MINIMO_SENHA} caracteres. Senha repetida de outro site, troque.
        </li>
        <li className={copia ? "" : "tb-end__falta"}>
          {copia ? <Check size={15} aria-hidden="true" /> : <TriangleAlert size={15} aria-label="Atenção" />}
          <span>{copia ? `Cópia de segurança automática ligada. A última saiu ${vistoHa(copia)}.` : "Ainda não há cópia de segurança."}</span>
          {!copia && (
            <Botao tamanho="sm" disabled={copiando} onClick={() => void copiarAgora()}>
              {copiando ? "Copiando" : "Fazer agora"}
            </Botao>
          )}
        </li>
      </ul>
      <Erro>{falha}</Erro>
    </div>
  );
}
