import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { ArrowRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { CategoriaModelo, ModeloBot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Cartao } from "@/componentes/Cartao";
import { Modal } from "@/componentes/Modal";
import { useLoja } from "@/estado/loja";
import { formatarDataCurta } from "@/estado/util";
import "./ModalModelos.css";

const CATEGORIAS_MODELO: Array<{ id: "todos" | CategoriaModelo; nome: string }> = [
  { id: "todos", nome: "Todos" },
  { id: "geral", nome: "Geral" },
  { id: "vendas", nome: "Vendas" },
  { id: "marketing", nome: "Marketing" },
  { id: "atendimento", nome: "Atendimento" },
  { id: "pessoas", nome: "Pessoas" },
  { id: "operacoes", nome: "Operações" },
  { id: "produto", nome: "Produto" },
  { id: "engenharia", nome: "Engenharia" },
  { id: "vida", nome: "Vida" },
];

const ORDEM_DAS_CATEGORIAS = CATEGORIAS_MODELO.map((c) => c.id);
const nomeDaCategoria = (id: string) => CATEGORIAS_MODELO.find((c) => c.id === id)?.nome ?? id;

type TelaImportar =
  | { tipo: "resumo" }
  | { tipo: "contexto" }
  | { tipo: "habilidade"; idx: number }
  | { tipo: "rotinas" }
  | { tipo: "rotina"; idx: number }
  | { tipo: "integracoes" };

export function ModalModelos() {
  const galeriaAberta = useLoja((s) => s.modalModelos);
  const modelo = useLoja((s) => s.modeloParaImportar);
  const modelos = useLoja((s) => s.modelos);
  const carregarModelos = useLoja((s) => s.carregarModelos);
  const importarModelo = useLoja((s) => s.importarModelo);
  const notificar = useLoja((s) => s.notificar);

  const [categoria, setCategoria] = useState<"todos" | CategoriaModelo>("todos");
  const [tela, setTela] = useState<TelaImportar>({ tipo: "resumo" });
  const [importando, setImportando] = useState(false);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const filtrosRef = useRef<HTMLDivElement>(null);
  const [marcador, setMarcador] = useState<{ left: number; top: number; width: number } | null>(null);

  const fecharGaleria = () => useLoja.setState({ modalModelos: false });

  useEffect(() => {
    if (galeriaAberta) void carregarModelos();
  }, [galeriaAberta, carregarModelos]);

  useEffect(() => {
    setTela({ tipo: "resumo" });
    setImportando(false);
  }, [modelo]);

  const filtrados = useMemo(
    () =>
      categoria === "todos"
        ? modelos.toSorted((a, b) => ORDEM_DAS_CATEGORIAS.indexOf(a.categoria) - ORDEM_DAS_CATEGORIAS.indexOf(b.categoria))
        : modelos.filter((m) => m.categoria === categoria),
    [modelos, categoria],
  );

  // O fundo do filtro escolhido desliza de um para o outro, então precisa saber onde cada um está.
  useLayoutEffect(() => {
    if (!galeriaAberta) return;
    const medir = () => {
      const ativo = filtrosRef.current?.querySelector<HTMLElement>(".tb-modelos__filtro--ativo");
      if (ativo) setMarcador({ left: ativo.offsetLeft, top: ativo.offsetTop, width: ativo.offsetWidth });
    };
    const quadro = requestAnimationFrame(medir);
    window.addEventListener("resize", medir);
    return () => {
      cancelAnimationFrame(quadro);
      window.removeEventListener("resize", medir);
    };
  }, [galeriaAberta, categoria, modelos.length]);

  const lerJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const arq = e.target.files?.[0];
    e.target.value = "";
    if (!arq) return;
    try {
      const parsed = JSON.parse(await arq.text()) as ModeloBot;
      if (!parsed.nome) throw new Error();
      useLoja.setState({ modeloParaImportar: parsed });
    } catch {
      notificar("Arquivo inválido", "Escolha um arquivo JSON de bot do Timobot.");
    }
  };

  const confirmarImportacao = async () => {
    if (!modelo || importando) return;
    setImportando(true);
    await importarModelo(modelo);
    setImportando(false);
  };

  const voltarImportar = () => {
    if (tela.tipo === "habilidade") setTela({ tipo: "contexto" });
    else if (tela.tipo === "rotina") setTela({ tipo: "rotinas" });
    else setTela({ tipo: "resumo" });
  };

  return (
    <>
      {/* Galeria de modelos, em página inteira por cima do app */}
      <Dialog.Root open={galeriaAberta} onOpenChange={(v) => !v && fecharGaleria()}>
        <Dialog.Portal>
          <Dialog.Content
            className="tb-modelos rolavel"
            tabIndex={-1}
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              (e.currentTarget as HTMLElement).focus();
            }}
          >
            <div className="tb-modelos__barra">
              <button type="button" className="tb-modelos__voltar" onClick={fecharGaleria}>
                <ChevronLeft size={17} />
                <span>Voltar</span>
              </button>
              <BotaoIcone rotulo="Fechar" tamanho={36} onClick={fecharGaleria}>
                <X size={17} />
              </BotaoIcone>
            </div>

            <div className="tb-modelos__conteudo">
              <div className="tb-modelos__trilha">
                <strong>Timobot</strong>
                <span>Modelos</span>
              </div>

              <div className="tb-modelos__abertura">
                <Dialog.Title className="tb-modelos__titulo">Comece por um modelo.</Dialog.Title>
                <p className="tb-modelos__texto">
                  <strong>{modelos.length} Bots prontos para usar.</strong> Tem para vendas, marketing, atendimento, operações, produto e
                  para a vida fora do trabalho. Adicione um e depois mude o que quiser, até ele trabalhar do seu jeito.
                </p>
                <div className="tb-modelos__botoes">
                  <Botao
                    variante="primario"
                    onClick={() => useLoja.setState({ modalModelos: false, modalCriarBot: true })}
                  >
                    Criar do zero
                  </Botao>
                  <input ref={arquivoRef} type="file" accept=".json,application/json" hidden onChange={(e) => void lerJson(e)} />
                  <Botao variante="contorno" onClick={() => arquivoRef.current?.click()}>
                    Importar arquivo
                  </Botao>
                </div>
              </div>

              <div className="tb-modelos__filtros" ref={filtrosRef}>
                {marcador && <span className="tb-modelos__marcador" style={marcador} aria-hidden="true" />}
                {CATEGORIAS_MODELO.map((cat) => {
                  const qtd = cat.id === "todos" ? modelos.length : modelos.filter((m) => m.categoria === cat.id).length;
                  if (qtd === 0 && cat.id !== "todos") return null;
                  const ativo = categoria === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={ativo}
                      className={["tb-modelos__filtro", ativo ? "tb-modelos__filtro--ativo" : ""].filter(Boolean).join(" ")}
                      onClick={() => setCategoria(cat.id)}
                    >
                      <span>{cat.nome}</span>
                      <span className="tb-modelos__qtd">{qtd}</span>
                    </button>
                  );
                })}
              </div>

              <div className="tb-modelos__grade" key={categoria}>
                {filtrados.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="tb-modelo-card"
                    onClick={() => useLoja.setState({ modeloParaImportar: m })}
                  >
                    <AvatarBot forma={m.forma} cor={m.cor} tamanho={42} humor="descanso" reage={false} />
                    <span className="tb-modelo-card__cat">{nomeDaCategoria(m.categoria)}</span>
                    <span className="tb-modelo-card__nome">{m.nome}</span>
                    <span className="tb-modelo-card__desc">{m.descricao}</span>
                    <span className="tb-modelo-card__acao">
                      Adicionar ao Timobot
                      <ArrowRight size={15} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Janela de revisão e importação (440px) */}
      <Modal
        aberto={modelo !== null}
        aoMudarAberto={(v) => !v && useLoja.setState({ modeloParaImportar: null })}
        titulo={modelo?.nome ?? "Importar bot"}
        ocultarCabecalho
        largura={440}
        altura={tela.tipo === "resumo" ? 490 : 640}
        semPadding
      >
        {modelo && (
          <div className="tb-importar">
            <div className="tb-importar__topo">
              {tela.tipo !== "resumo" ? (
                <button type="button" className="tb-importar__voltar" onClick={voltarImportar}>
                  <ChevronLeft size={16} />
                  <span>
                    {tela.tipo === "contexto"
                      ? "Contexto"
                      : tela.tipo === "rotinas"
                        ? "Rotinas"
                        : tela.tipo === "integracoes"
                          ? "Integrações"
                          : tela.tipo === "habilidade"
                            ? modelo.habilidades[tela.idx]?.nome
                            : modelo.rotinas[tela.idx]?.nome}
                  </span>
                </button>
              ) : (
                <span />
              )}
              <BotaoIcone rotulo="Fechar" tamanho={30} onClick={() => useLoja.setState({ modeloParaImportar: null })}>
                <X size={16} />
              </BotaoIcone>
            </div>

            <div className="tb-importar__corpo rolavel" key={tela.tipo}>
              {tela.tipo === "resumo" && (
                <div className="tb-importar__resumo">
                  <AvatarBot forma={modelo.forma} cor={modelo.cor} tamanho={62} humor="atento" />
                  <h3>{modelo.nome}</h3>
                  <p>{modelo.descricao}</p>

                  <Cartao dividido className="tb-importar__lista">
                    <button type="button" className="tb-importar__linha" onClick={() => setTela({ tipo: "contexto" })}>
                      <div>
                        <div className="tb-importar__linha-titulo">Contexto</div>
                        <div className="tb-importar__linha-sub">
                          Instruções, {modelo.memorias.length} {modelo.memorias.length === 1 ? "memória" : "memórias"} e{" "}
                          {modelo.habilidades.length} {modelo.habilidades.length === 1 ? "habilidade" : "habilidades"}
                        </div>
                      </div>
                      <ChevronRight size={15} />
                    </button>

                    <button type="button" className="tb-importar__linha" onClick={() => setTela({ tipo: "rotinas" })}>
                      <div>
                        <div className="tb-importar__linha-titulo">Rotinas</div>
                        <div className="tb-importar__linha-sub">
                          {modelo.rotinas.length === 0
                            ? "Nenhuma rotina"
                            : modelo.rotinas.length === 1
                              ? modelo.rotinas[0].nome
                              : `${modelo.rotinas[0].nome} e ${modelo.rotinas.length - 1} outra${modelo.rotinas.length > 2 ? "s" : ""}`}
                        </div>
                      </div>
                      <ChevronRight size={15} />
                    </button>

                    <button type="button" className="tb-importar__linha" onClick={() => setTela({ tipo: "integracoes" })}>
                      <div>
                        <div className="tb-importar__linha-titulo">Integrações</div>
                        <div className="tb-importar__linha-sub">
                          {modelo.integracoes.length > 0 ? modelo.integracoes.join(", ") : "Nenhuma obrigatória"}
                        </div>
                      </div>
                      <ChevronRight size={15} />
                    </button>
                  </Cartao>
                </div>
              )}

              {tela.tipo === "contexto" && (
                <div className="tb-importar__detalhe">
                  <div className="tb-importar__sec-titulo">Instruções</div>
                  <div className="tb-importar__bloco-texto">{modelo.instrucoes || modelo.descricao}</div>

                  {modelo.memorias.length > 0 && (
                    <>
                      <div className="tb-importar__sec-titulo">Memórias ({modelo.memorias.length})</div>
                      <Cartao dividido>
                        {modelo.memorias.map((mem, i) => (
                          <div key={i} className="tb-importar__mem-item">
                            {mem}
                          </div>
                        ))}
                      </Cartao>
                    </>
                  )}

                  {modelo.habilidades.length > 0 && (
                    <>
                      <div className="tb-importar__sec-titulo">Habilidades ({modelo.habilidades.length})</div>
                      <Cartao dividido>
                        {modelo.habilidades.map((hab, i) => (
                          <button
                            key={hab.nome}
                            type="button"
                            className="tb-importar__linha"
                            onClick={() => setTela({ tipo: "habilidade", idx: i })}
                          >
                            <div>
                              <div className="tb-importar__linha-titulo">{hab.nome}</div>
                              <div className="tb-importar__linha-sub">{hab.descricao}</div>
                            </div>
                            <ChevronRight size={15} />
                          </button>
                        ))}
                      </Cartao>
                    </>
                  )}
                </div>
              )}

              {tela.tipo === "habilidade" && modelo.habilidades[tela.idx] && (
                <div className="tb-importar__detalhe">
                  <div className="tb-importar__sec-titulo">Descrição</div>
                  <div className="tb-importar__bloco-texto">{modelo.habilidades[tela.idx].descricao}</div>
                  <div className="tb-importar__sec-titulo">Conteúdo</div>
                  <pre className="tb-importar__pre">{modelo.habilidades[tela.idx].conteudo}</pre>
                </div>
              )}

              {tela.tipo === "rotinas" && (
                <div className="tb-importar__detalhe">
                  {modelo.rotinas.length === 0 ? (
                    <div className="tb-apps__vazio">Este modelo não inclui rotinas.</div>
                  ) : (
                    <Cartao dividido>
                      {modelo.rotinas.map((r, i) => (
                        <button
                          key={r.nome}
                          type="button"
                          className="tb-importar__linha"
                          onClick={() => setTela({ tipo: "rotina", idx: i })}
                        >
                          <div>
                            <div className="tb-importar__linha-titulo">{r.nome}</div>
                            <div className="tb-importar__linha-sub">{r.quando} (nasce pausada)</div>
                          </div>
                          <ChevronRight size={15} />
                        </button>
                      ))}
                    </Cartao>
                  )}
                </div>
              )}

              {tela.tipo === "rotina" && modelo.rotinas[tela.idx] && (
                <div className="tb-importar__detalhe">
                  <div className="tb-importar__sec-titulo">Agendamento</div>
                  <div className="tb-importar__bloco-texto">
                    {modelo.rotinas[tela.idx].quando} ({modelo.rotinas[tela.idx].cron})
                  </div>
                  <div className="tb-importar__sec-titulo">Instruções</div>
                  <pre className="tb-importar__pre">{modelo.rotinas[tela.idx].instrucoes}</pre>
                </div>
              )}

              {tela.tipo === "integracoes" && (
                <div className="tb-importar__detalhe">
                  {modelo.integracoes.length === 0 ? (
                    <div className="tb-apps__vazio">Funciona sem integrações externas.</div>
                  ) : (
                    <Cartao dividido>
                      {modelo.integracoes.map((app) => (
                        <div key={app} className="tb-importar__mem-item">
                          {app}
                        </div>
                      ))}
                    </Cartao>
                  )}
                </div>
              )}
            </div>

            <div className="tb-importar__rodape">
              <span className="tb-importar__data">
                Atualizado {modelo.atualizadoEm ? formatarDataCurta(modelo.atualizadoEm) : "hoje"}
              </span>
              <div className="tb-importar__acoes">
                <Botao variante="secundario" onClick={() => useLoja.setState({ modeloParaImportar: null })}>
                  Cancelar
                </Botao>
                <Botao variante="primario" style={{ minWidth: 132 }} disabled={importando} onClick={() => void confirmarImportacao()}>
                  {importando ? "Adicionando..." : "Adicionar bot"}
                </Botao>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
