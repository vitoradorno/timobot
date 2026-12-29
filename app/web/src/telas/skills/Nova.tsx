import { useState } from "react";
import { ChevronRight, FileUp } from "lucide-react";
import { comCorpo, pedirNoEspacoAtual as pedir } from "@/estado/api";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { Cartao } from "@/componentes/Cartao";
import { Segmentado } from "@/componentes/Segmentado";
import { Campos, completa, type Dados } from "./Campos";
import type { Fazer } from "./Janela";
import type { Previa } from "./Revisar";

const VAZIA: Dados = { nome: "", apelido: "", descricao: "", conteudo: "" };
const EXEMPLO: Dados = {
  nome: "Retomar uma proposta",
  apelido: "",
  descricao: "Quando um cliente ficar sete dias sem responder ao orçamento.",
  conteudo:
    "1. Confira o nome, a data e o serviço na proposta.\n2. Escreva uma mensagem de até três frases. Lembre o benefício e pergunte se ficou alguma dúvida.\n3. Mostre o rascunho antes de enviar.",
};
const ABAS = [
  { valor: "escrever" as const, rotulo: "Escrever" },
  { valor: "arquivo" as const, rotulo: "Arquivo" },
  { valor: "github" as const, rotulo: "GitHub" },
];
const LIMITE = 16 * 1024 ** 2;
/** `dono/projeto` ou um endereço: o que sobra é assunto para procurar. */
const ehEndereco = (v: string) => /^https?:\/\/|github\.com|^[\w.-]+\/[\w.-]+/i.test(v.trim());

export function Nova({ ocupado, fazer, conferir }: { ocupado: boolean; fazer: Fazer; conferir: (p: Previa) => void }) {
  const [aba, trocar] = useState<(typeof ABAS)[number]["valor"]>("escrever");
  const [dados, mudar] = useState(VAZIA);
  const [texto, digitar] = useState("");
  const [achadas, listar] = useState<Array<{ nome: string; endereco: string }>>();
  const [emCima, passar] = useState(false);
  const vazia = !dados.nome && !dados.descricao && !dados.conteudo;

  const enviar = (f?: File) =>
    f &&
    void fazer(async () => {
      if (f.size > LIMITE) throw Error("Envie um arquivo de até 16 MB.");
      conferir(await pedir("/skills/importar?nome=" + encodeURIComponent(f.name), { method: "POST", body: f }));
    });
  const trazer = (endereco: string) => void fazer(async () => conferir(await pedir("/skills/importar", comCorpo("POST", { endereco }))));
  const procurar = () => void fazer(async () => listar(await pedir("/skills/catalogo?q=" + encodeURIComponent(texto.trim()))));

  return (
    <>
      <Segmentado variante="caixa" opcoes={ABAS} valor={aba} aoMudar={trocar} />

      {aba === "escrever" && (
        <>
          <Campos dados={dados} mudar={mudar} />
          <div className="tb-sk__rodape">
            {vazia ? (
              <Botao variante="fantasma" className="tb-sk__esquerda" onClick={() => mudar(EXEMPLO)}>
                Preencher com um exemplo
              </Botao>
            ) : (
              <small className="tb-sk__esquerda">Começa ligada em todos os bots.</small>
            )}
            <Botao
              variante="primario"
              disabled={!completa(dados) || ocupado}
              onClick={() => void fazer(() => pedir("/skills", comCorpo("POST", { nome: dados.nome, descricao: dados.descricao, conteudo: dados.conteudo, todos: true })), true)}
            >
              Criar skill
            </Botao>
          </div>
        </>
      )}

      {aba === "arquivo" && (
        <label
          className={emCima ? "tb-sk__soltar tb-sk__soltar--em-cima" : "tb-sk__soltar"}
          onDragOver={(e) => (e.preventDefault(), passar(true))}
          onDragLeave={() => passar(false)}
          onDrop={(e) => {
            e.preventDefault();
            passar(false);
            enviar(e.dataTransfer.files[0]);
          }}
        >
          <input
            type="file"
            className="sr-only"
            accept=".md,.zip,.skill"
            onChange={(e) => {
              enviar(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <FileUp size={24} aria-hidden />
          <strong>Solte o arquivo aqui ou clique para escolher</strong>
          <small>.md, .zip ou .skill, até 16 MB</small>
        </label>
      )}

      {aba === "github" && (
        <>
          <form
            className="tb-sk__busca"
            onSubmit={(e) => {
              e.preventDefault();
              if (!texto.trim()) return;
              if (ehEndereco(texto)) trazer(texto.trim());
              else procurar();
            }}
          >
            <Campo autoFocus aria-label="Endereço do GitHub ou assunto" placeholder="Cole o endereço ou procure por um assunto" value={texto} onChange={(e) => digitar(e.target.value)} />
            <Botao type="submit" variante="primario" disabled={!texto.trim() || ocupado}>
              {!texto.trim() || ehEndereco(texto) ? "Abrir" : "Procurar"}
            </Botao>
          </form>
          {!achadas && <small>A procura por assunto usa o catálogo público skills.sh. Nada é guardado sem você conferir.</small>}
          {achadas && !achadas.length && <p>Nada com esse assunto. Tente outra palavra ou cole o endereço do projeto.</p>}
          {!!achadas?.length && (
            <Cartao dividido>
              {achadas.map((r) => (
                <button type="button" className="tb-sk__achada" key={r.endereco} disabled={ocupado} onClick={() => trazer(r.endereco)}>
                  <span>
                    <strong>{r.nome}</strong>
                    <small>{r.endereco.replace(/^https:\/\/github\.com\//, "")}</small>
                  </span>
                  <ChevronRight size={16} aria-hidden />
                </button>
              ))}
            </Cartao>
          )}
        </>
      )}
    </>
  );
}
