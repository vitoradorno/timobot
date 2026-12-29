import { useState } from "react";
import { Download, Pencil } from "lucide-react";
import Markdown from "react-markdown";
import type { Skill, SkillAberta } from "@comum/skills";
import { useLoja } from "@/estado/loja";
import { base } from "@/estado/rota";
import { comCorpo, pedirNoEspacoAtual as pedir } from "@/estado/api";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { Chave } from "@/componentes/Chave";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { Campos, completa, type Dados } from "./Campos";
import type { Fazer } from "./Janela";
import type { Previa } from "./Revisar";

interface Versao {
  id: number;
  em: string;
  nome: string;
}

interface Props {
  skill: SkillAberta;
  exemplo: boolean;
  ocupado: boolean;
  editando: boolean;
  editar: (sim: boolean) => void;
  fazer: Fazer;
  recarregar: () => Promise<void>;
  conferir: (p: Previa) => void;
  apagar: () => void;
}

const ORIGEM: Record<Skill["origem"], string> = { voce: "Criada por você", bot: "Criada pelo bot", importada: "Importada", modelo: "Pronta do Timobot" };

export function Aberta({ skill, exemplo, ocupado, editando, editar, fazer, recarregar, conferir, apagar }: Props) {
  const bots = useLoja((s) => s.bots);
  const [dados, mudar] = useState<Dados>(skill);
  const [arquivo, mostrar] = useState<{ caminho: string; texto: string }>();
  const [versoes, listar] = useState<Versao[]>();
  const [versao, abrir] = useState<Dados & { id: number }>();
  const url = "/skills/" + skill.id;
  const mandar = (corpo: object) => fazer(async () => (await pedir(url, comCorpo("PATCH", { ...corpo, antes: skill.atualizadaEm })), recarregar()));

  if (editando) {
    return (
      <>
        <Campos comApelido dados={dados} mudar={mudar} />
        <div className="tb-sk__rodape">
          <Botao onClick={() => editar(false)}>Cancelar</Botao>
          <Botao
            variante="primario"
            disabled={!completa(dados) || ocupado}
            onClick={() =>
              void fazer(async () => {
                const { nome, apelido, descricao, conteudo } = dados;
                await pedir(url, comCorpo("PATCH", { nome, apelido, descricao, conteudo, antes: skill.atualizadaEm }));
                await recarregar();
                editar(false);
              })
            }
          >
            Salvar
          </Botao>
        </div>
      </>
    );
  }

  const titulo = `# ${skill.nome}\n`;
  return (
    <>
      <div className="tb-sk__chamar">
        <code>/{skill.apelido}</code>
        <small>{[ORIGEM[skill.origem], skill.usos === 1 ? "usada 1 vez" : skill.usos ? `usada ${skill.usos} vezes` : ""].filter(Boolean).join(" · ")}</small>
      </div>

      <section className="tb-sk__parte">
        <header>
          <h3>Passo a passo</h3>
          {!exemplo && (
            <Botao tamanho="sm" variante="fantasma" icone={<Pencil size={14} />} onClick={() => (mudar(skill), editar(true))}>
              Editar
            </Botao>
          )}
        </header>
        <div className="tb-sk__texto rolavel" tabIndex={0}>
          <Markdown skipHtml components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ children }) => <span>{children}</span> }}>
            {skill.conteudo.startsWith(titulo) ? skill.conteudo.slice(titulo.length) : skill.conteudo}
          </Markdown>
        </div>
      </section>

      {!exemplo && (
        <>
          <section className="tb-sk__parte">
            <h3>Quem usa</h3>
            <Cartao dividido>
              {bots.map((b) => (
                <LinhaDeAjuste
                  key={b.id}
                  icone={<AvatarBot forma={b.forma} cor={b.cor} tamanho={24} />}
                  titulo={b.nome}
                  controle={
                    <Chave
                      rotulo={b.nome}
                      ligada={skill.bots.includes(b.id)}
                      desabilitada={ocupado}
                      aoMudar={(ligada) => void fazer(async () => (await pedir(`${url}/bots/${b.id}`, comCorpo("PUT", { ligada })), recarregar()))}
                    />
                  }
                />
              ))}
              <LinhaDeAjuste
                titulo="Só quando eu chamar"
                descricao={`O bot não usa por conta própria, só se alguém escrever /${skill.apelido}.`}
                controle={<Chave rotulo="Só quando eu chamar" ligada={skill.soManual} desabilitada={ocupado} aoMudar={(soManual) => void mandar({ soManual })} />}
              />
            </Cartao>
          </section>

          {skill.apoio.length > 0 && (
            <section className="tb-sk__parte">
              <h3>Arquivos</h3>
              <Cartao dividido>
                {skill.apoio.map((a) => {
                  const link = `${url}/apoio?arquivo=${encodeURIComponent(a.caminho)}`;
                  return (
                    <div key={a.caminho} className="tb-sk__arquivo">
                      <button
                        type="button"
                        aria-expanded={arquivo?.caminho === a.caminho}
                        onClick={() =>
                          arquivo?.caminho === a.caminho
                            ? mostrar(undefined)
                            : void fazer(async () => mostrar({ caminho: a.caminho, texto: (await pedir<{ texto: string }>(link + "&ler=1")).texto }))
                        }
                      >
                        {a.caminho}
                      </button>
                      <a href={`${base()}/api${link}`} download aria-label={"Baixar " + a.caminho}>
                        <Download size={16} aria-hidden />
                      </a>
                      {arquivo?.caminho === a.caminho && <pre className="rolavel">{arquivo.texto}</pre>}
                    </div>
                  );
                })}
              </Cartao>
            </section>
          )}

          {versoes && (
            <section className="tb-sk__parte">
              <h3>Histórico</h3>
              {versoes.length === 0 && <p>Esta é a primeira versão. As anteriores aparecem aqui quando a skill mudar.</p>}
              {versoes.length > 0 && (
                <Cartao dividido>
                  {versoes.map((v) => (
                    <div key={v.id} className="tb-sk__arquivo">
                      <button
                        type="button"
                        aria-expanded={versao?.id === v.id}
                        onClick={() => (versao?.id === v.id ? abrir(undefined) : void fazer(async () => abrir({ ...(await pedir<Dados>(`${url}/versoes/${v.id}`)), id: v.id })))}
                      >
                        {new Date(v.em).toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short" })}
                      </button>
                      {versao?.id === v.id && (
                        <>
                          <pre className="rolavel">{`${versao.descricao}\n\n${versao.conteudo}`}</pre>
                          <Botao
                            tamanho="sm"
                            disabled={ocupado}
                            onClick={() =>
                              void fazer(async () => {
                                await pedir(`${url}/versoes/${v.id}`, comCorpo("POST", { antes: skill.atualizadaEm }));
                                abrir(undefined);
                                await recarregar();
                                listar(await pedir(`${url}/versoes`));
                              })
                            }
                          >
                            Voltar a esta versão
                          </Botao>
                        </>
                      )}
                    </div>
                  ))}
                </Cartao>
              )}
            </section>
          )}

          <div className="tb-sk__rodape">
            <Botao variante="fantasma" className="tb-sk__esquerda" onClick={apagar}>
              Apagar
            </Botao>
            {skill.fonte && (
              <Botao disabled={ocupado} onClick={() => void fazer(async () => conferir(await pedir("/skills/importar", comCorpo("POST", { id: skill.id }))))}>
                Procurar versão nova
              </Botao>
            )}
            {!versoes && (
              <Botao disabled={ocupado} onClick={() => void fazer(async () => listar(await pedir(`${url}/versoes`)))}>
                Histórico
              </Botao>
            )}
            <a className="tb-botao tb-botao--secundario tb-botao--md" href={`${base()}/api${url}/arquivo.zip`} download>
              Baixar
            </a>
          </div>
        </>
      )}
    </>
  );
}
