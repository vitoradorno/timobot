import { lerConfiguracao, type ServidorExterno } from "@comum/aplicativos";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Eye, EyeOff, Plus, Search } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import type { ConectorTela, ResultadoDescobertaApp } from "@/estado/fatias/aplicativos";
import { useLoja } from "@/estado/loja";

interface Props {
  conectados: ConectorTela[];
  configurados: ConectorTela[];
  podeGerenciar: boolean;
  externo?: ServidorExterno;
  abrirFormularioInicial?: boolean;
  cartao: (c: ConectorTela) => React.ReactNode;
  aoExplorarCatalogo: () => void;
  aoAbrirConector: (id: string) => void;
}

export function GerenciarAplicativos({
  conectados,
  configurados,
  podeGerenciar,
  externo,
  abrirFormularioInicial = false,
  cartao,
  aoExplorarCatalogo,
  aoAbrirConector,
}: Props) {
  const descobrirConector = useLoja((s) => s.descobrirConector);
  const adicionarConectorMcp = useLoja((s) => s.adicionarConectorMcp);
  const iniciarEntradaConector = useLoja((s) => s.iniciarEntradaConector);
  const abrirEntrada = useLoja((s) => s.abrirEntrada);

  const [adicionando, setAdicionando] = useState(abrirFormularioInicial);
  const versao = useRef(0);
  const [endereco, setEndereco] = useState(externo?.endereco ?? "");
  const [nome, setNome] = useState(externo?.nome ?? "");
  const [verificando, setVerificando] = useState(false);
  const [descoberta, setDescoberta] = useState<ResultadoDescobertaApp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [clienteId, setClienteId] = useState("");
  const [clienteSegredo, setClienteSegredo] = useState("");
  const [cabecalhoNome, setCabecalhoNome] = useState("Authorization");
  const [cabecalhoValor, setCabecalhoValor] = useState("");
  const [mostrarSegredo, setMostrarSegredo] = useState(false);

  useEffect(() => {
    if (abrirFormularioInicial) setAdicionando(true);
  }, [abrirFormularioInicial]);

  const comAtencao = configurados.filter((c) => c.estado !== "conectado");

  const encerrar = () => {
    versao.current++;
    setAdicionando(false);
    setEndereco("");
    setNome("");
    setDescoberta(null);
    setErro(null);
    setClienteId("");
    setClienteSegredo("");
    setCabecalhoNome("Authorization");
    setCabecalhoValor("");
  };

  const verificarEndereco = async (urlTexto = endereco) => {
    const limpo = urlTexto.trim();
    if (!limpo) return;
    setErro(null);
    const atual = ++versao.current;
    setVerificando(true);
    try {
      const info = await descobrirConector(limpo);
      if (atual !== versao.current) return;
      setDescoberta(cabecalhoValor ? { ...info, modo: "chave" } : info);
      if (!nome.trim()) setNome(info.nomeSugerido);
    } catch (e) {
      if (atual !== versao.current) return;
      setDescoberta(null);
      setErro(e instanceof Error ? e.message : "Não consegui verificar este endereço. Confira e tente de novo.");
    } finally {
      setVerificando(false);
    }
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim() || !endereco.trim()) return;
    setErro(null);
    setSalvando(true);
    let criadoId: string | undefined;
    try {
      const criado = await adicionarConectorMcp(nome.trim(), endereco.trim(), {
        clienteId: descoberta?.modo === "oauth_cliente" ? clienteId.trim() : undefined,
        clienteSegredo: descoberta?.modo === "oauth_cliente" ? clienteSegredo.trim() : undefined,
        cabecalhoNome: descoberta?.modo === "chave" ? cabecalhoNome.trim() : undefined,
        cabecalhoValor: descoberta?.modo === "chave" ? cabecalhoValor.trim() : undefined,
      });
      if (!criado) return;
      criadoId = criado.id;
      if (criado.estado === "precisa_entrar" && (descoberta?.modo === "oauth" || descoberta?.modo === "oauth_cliente")) {
        const res = await iniciarEntradaConector(criado.id, {
          clienteId: clienteId.trim() || undefined,
          clienteSegredo: clienteSegredo.trim() || undefined,
        });
        if ("conectado" in res && !res.conectado) {
          abrirEntrada(criado.id, res.endereco);
        }
      }
      encerrar();
      aoAbrirConector(criado.id);
    } catch (err) {
      if (criadoId) {
        encerrar();
        aoAbrirConector(criadoId);
      } else setErro(err instanceof Error ? err.message : "Não consegui adicionar este servidor.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <div className="tb-apps__cabeca tb-apps__cabeca--sub">
        <h2>Gerenciar aplicativos</h2>
      </div>

      {adicionando ? null : conectados.length === 0 && comAtencao.length === 0 ? (
        <div className="tb-apps__estado-vazio tb-apps__estado-vazio--compacto">
          <AvatarBot forma="bolinha" cor="preto" tamanho={48} humor="descanso" reage={false} />
          <p className="tb-apps__estado-titulo">Nenhum aplicativo conectado ainda</p>
          <p className="tb-apps__estado-sub">
            Ligue um aplicativo do catálogo para seus bots consultarem e trabalharem direto nele.
          </p>
          <div className="tb-apps__detalhe-acoes">
            <Botao variante="primario" onClick={aoExplorarCatalogo}>
              Explorar catálogo
            </Botao>
          </div>
        </div>
      ) : (
        <>
          {comAtencao.length > 0 && (
            <>
              <div className="tb-apps__rotulo">Precisam de atenção</div>
              <div className="tb-apps__grade">{comAtencao.map(cartao)}</div>
            </>
          )}
          {conectados.length > 0 && (
            <>
              <div className={["tb-apps__rotulo", comAtencao.length > 0 ? "tb-apps__rotulo--longe" : ""].filter(Boolean).join(" ")}>
                Conectados
              </div>
              <div className="tb-apps__grade">{conectados.map(cartao)}</div>
            </>
          )}
        </>
      )}

      {podeGerenciar && (
        <>
          <div className="tb-apps__rotulo tb-apps__rotulo--longe">Servidor próprio</div>
          <p className="tb-apps__explica">
            Cole um endereço com https ou a configuração do servidor. Confira o destino antes de enviar uma chave.
          </p>

          {adicionando ? (
            <form className="tb-apps__novo" onSubmit={(e) => void enviar(e)}>
              {externo && <p className="tb-apps__aviso-ambar">Fora do nosso catálogo. Não conferimos o servidor de {externo.dominio}.</p>}
              <div className="tb-apps__novo-endereco">
                <Campo
                  autoFocus
                  type="text"
                  autoComplete="off"
                  placeholder="https://mcp.exemplo.com/mcp"
                  aria-label="Endereço do servidor MCP"
                  value={endereco}
                  onChange={(e) => {
                    const texto = e.target.value.trimStart();
                    versao.current++;
                    setDescoberta(null);
                    setErro(null);
                    setCabecalhoValor("");
                    setCabecalhoNome("Authorization");
                    setClienteId("");
                    setClienteSegredo("");
                    setMostrarSegredo(false);
                    if (!texto.startsWith("{")) {
                      setEndereco(texto);
                      return;
                    }
                    setEndereco("");
                    setNome("");
                    try {
                      const config = lerConfiguracao(texto);
                      setEndereco(config.endereco);
                      setNome(config.nome);
                      setCabecalhoNome(config.cabecalhoNome);
                      setCabecalhoValor(config.cabecalhoValor);
                      if (config.cabecalhoValor) setDescoberta({
                        nomeSugerido: config.nome, endereco: config.endereco, modo: "chave",
                      });
                    } catch (erro) {
                      setErro(erro instanceof Error ? erro.message : "Confira a configuração.");
                    }
                  }}
                />
                <Botao
                  variante="secundario"
                  icone={<Search size={14} />}
                  disabled={!endereco.trim() || verificando}
                  onClick={() => void verificarEndereco()}
                >
                  {verificando ? "Verificando…" : "Verificar"}
                </Botao>
              </div>

              {descoberta && (
                <div className="tb-apps__descoberta" role="status">
                  <CheckCircle2 size={16} />
                  <div>
                    <strong>{resumoDescoberta(descoberta)}</strong>
                    {descoberta.aviso && <span>{descoberta.aviso}</span>}
                  </div>
                </div>
              )}

              <Campo
                placeholder="Nome do aplicativo"
                aria-label="Nome do aplicativo"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
              />

              {descoberta?.modo === "oauth_cliente" && (
                <div className="tb-apps__campos-entrada">
                  <Campo
                    placeholder="ID do cliente"
                    aria-label="ID do cliente"
                    value={clienteId}
                    onChange={(e) => setClienteId(e.target.value)}
                  />
                  <div className="tb-apps__senha-wrap">
                    <Campo
                      type={mostrarSegredo ? "text" : "password"}
                      placeholder="Segredo do cliente (opcional)"
                      aria-label="Segredo do cliente"
                      value={clienteSegredo}
                      onChange={(e) => setClienteSegredo(e.target.value)}
                    />
                    <button
                      type="button"
                      className="tb-apps__olho"
                      aria-label={mostrarSegredo ? "Esconder segredo" : "Mostrar segredo"}
                      onClick={() => setMostrarSegredo((v) => !v)}
                    >
                      {mostrarSegredo ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              )}

              {descoberta?.modo === "chave" && (
                <div className="tb-apps__campos-entrada">
                  <Campo
                    placeholder="Cabeçalho (ex.: Authorization)"
                    aria-label="Nome do cabeçalho"
                    value={cabecalhoNome}
                    onChange={(e) => setCabecalhoNome(e.target.value)}
                  />
                  <div className="tb-apps__senha-wrap">
                    <Campo
                      type={mostrarSegredo ? "text" : "password"}
                      placeholder="Chave de acesso"
                      aria-label="Chave de acesso"
                      value={cabecalhoValor}
                      onChange={(e) => setCabecalhoValor(e.target.value)}
                    />
                    <button
                      type="button"
                      className="tb-apps__olho"
                      aria-label={mostrarSegredo ? "Esconder chave" : "Mostrar chave"}
                      onClick={() => setMostrarSegredo((v) => !v)}
                    >
                      {mostrarSegredo ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              )}

              {erro && (
                <p className="tb-apps__erro-linha" role="alert">
                  {erro}
                </p>
              )}

              <div className="tb-apps__novo-acoes">
                <Botao variante="fantasma" onClick={encerrar}>
                  Cancelar
                </Botao>
                <Botao type="submit" variante="primario" disabled={!nome.trim() || !endereco.trim() || salvando}>
                  {salvando
                    ? "Adicionando…"
                    : descoberta?.modo === "oauth" || descoberta?.modo === "oauth_cliente"
                      ? "Adicionar e entrar"
                      : "Adicionar"}
                </Botao>
              </div>
            </form>
          ) : (
            <Botao variante="secundario" icone={<Plus size={14} />} onClick={() => setAdicionando(true)}>
              Adicionar pelo endereço
            </Botao>
          )}
        </>
      )}
    </>
  );
}

function resumoDescoberta(d: ResultadoDescobertaApp): string {
  if (d.modo === "aberto") {
    const n = d.totalFerramentas ?? 0;
    const acoes = n === 1 ? "1 ação encontrada" : `${n} ações encontradas`;
    return `${d.servidor?.nome || d.nomeSugerido}: servidor aberto, ${acoes}`;
  }
  if (d.modo === "oauth") return "Entrada por OAuth pronta com um clique";
  if (d.modo === "oauth_cliente") return "Entrada por OAuth com ID e segredo do cliente";
  return "Servidor protegido por chave de acesso";
}
