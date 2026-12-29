import { useEffect, useRef, useState, type FormEvent } from "react";
import { ExternalLink } from "lucide-react";
import { PROVEDORES_IA, type ProvedorIa } from "@comum/ia";
import { Botao } from "@/componentes/Botao";
import { CampoDeEntrada } from "@/telas/entrada/pecas";
import { useEsc } from "./useEsc";
import "./CampoDeChave.css";

interface Props {
  provedor: ProvedorIa;
  /** pede também o endereço; só quando a chave está nascendo */
  comEndereco?: boolean;
  /** o que der errado aqui aparece embaixo do campo, e o que foi escrito continua lá */
  aoGuardar: (valor: string, endereco?: string) => Promise<void>;
  aoFechar: () => void;
}

export function CampoDeChave({ provedor, comEndereco = false, aoGuardar, aoFechar }: Props) {
  const [valor, setValor] = useState("");
  const [endereco, setEndereco] = useState("");
  const [erro, setErro] = useState<{ chave?: string; endereco?: string }>({});
  const [testando, setTestando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const campoEndereco = useRef<HTMLInputElement>(null);
  const formulario = useRef<HTMLFormElement>(null);
  useEsc(formulario, true, () => !testando && aoFechar());
  const p = PROVEDORES_IA.find((x) => x.id === provedor)!;
  const livre = provedor === "compativel";

  useEffect(() => {
    setErro({});
    (campoEndereco.current ?? campo.current)?.focus();
  }, [provedor]);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (testando) return;
    const chave = valor.trim();
    if (comEndereco && !/^https?:\/\/\S+$/.test(endereco.trim())) {
      setErro({ endereco: "Comece com http:// ou https://" });
      return campoEndereco.current?.focus();
    }
    if (!chave && !livre) {
      setErro({ chave: "Cole a chave aqui." });
      return campo.current?.focus();
    }
    // O começo errado quase sempre é a chave de outro serviço, ou só um pedaço dela.
    if (p.comeco && !chave.startsWith(p.comeco)) {
      setErro({ chave: `Esta não parece uma chave da ${p.nome}: elas começam com ${p.comeco}` });
      return campo.current?.focus();
    }
    setErro({});
    setTestando(true);
    try {
      await aoGuardar(chave, comEndereco ? endereco.trim() : undefined);
    } catch (falhou) {
      setErro({ chave: falhou instanceof Error ? falhou.message : "Não deu certo. Tente de novo." });
      campo.current?.focus();
    } finally {
      setTestando(false);
    }
  };

  return (
    <form
      ref={formulario}
      className="tb-chave-ia"
      noValidate
      autoComplete="off"
      onSubmit={(e) => void enviar(e)}
    >
      {comEndereco && (
        <CampoDeEntrada
          ref={campoEndereco}
          rotulo="Endereço"
          placeholder="http://localhost:11434/v1"
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          value={endereco}
          erro={erro.endereco}
          onChange={(e) => {
            setEndereco(e.target.value);
            setErro({});
          }}
        />
      )}
      <CampoDeEntrada
        ref={campo}
        rotulo={livre ? "Chave, se tiver" : "Chave"}
        type="password"
        // Chave não é senha de conta: sem isto o navegador oferece para guardar no lugar da senha da pessoa.
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        placeholder={p.comeco ? `${p.comeco}…` : undefined}
        value={valor}
        erro={erro.chave}
        ajuda="Fica só neste servidor e não aparece de novo."
        onChange={(e) => {
          setValor(e.target.value);
          setErro({});
        }}
      />
      <div className="tb-chave-ia__acoes">
        {p.endereco && (
          <a href={p.endereco} target="_blank" rel="noreferrer noopener">
            Criar uma chave
            <ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
        <Botao variante="fantasma" onClick={aoFechar} disabled={testando}>
          Cancelar
        </Botao>
        <Botao type="submit" variante="primario" className="tb-chave-ia__testar" aria-disabled={testando} aria-busy={testando}>
          {testando ? "Testando…" : "Testar e guardar"}
        </Botao>
      </div>
    </form>
  );
}
