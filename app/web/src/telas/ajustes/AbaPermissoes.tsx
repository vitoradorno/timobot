import { useEffect } from "react";
import { CheckCircle2, PauseCircle, Plus, Trash2 } from "lucide-react";
import type { Preferencias, RegraPermissao } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Cartao } from "@/componentes/Cartao";
import { Chave } from "@/componentes/Chave";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { MarcaApp } from "@/componentes/MarcaApp";
import { Menu } from "@/componentes/Menu";
import { Selecao } from "@/componentes/Selecao";
import { useLoja } from "@/estado/loja";
import { alcanca, usePapel } from "./papel";
import "./AbaPermissoes.css";

const MODOS_SEGUNDA_IA: Array<{
  valor: Preferencias["segundaIa"];
  titulo: string;
  descricao: string;
  padrao?: boolean;
}> = [
  {
    valor: "desligada",
    titulo: "Desligada",
    descricao: "Só as regras fixas e você decidem cada pedido.",
  },
  {
    valor: "avisar",
    titulo: "Avisar",
    descricao: "Mostra a opinião da segunda IA no cartão. Quem decide é você.",
    padrao: true,
  },
  {
    valor: "decidir",
    titulo: "Decidir o que é seguro",
    descricao: "Libera sem perguntar o que ela considera seguro e pedido por você. O resto pergunta.",
  },
];

export function AbaPermissoes() {
  const preferencias = useLoja((s) => s.preferencias);
  const atualizarPreferencias = useLoja((s) => s.atualizarPreferencias);
  const carregarPermissoes = useLoja((s) => s.carregarPermissoes);
  const carregarConectores = useLoja((s) => s.carregarConectores);
  const podeMudar = alcanca(usePapel(), "admin");
  const modoSegundaIa = preferencias.segundaIa ?? "avisar";

  useEffect(() => {
    void carregarPermissoes();
    void carregarConectores();
  }, [carregarPermissoes, carregarConectores]);

  return (
    <div className="tb-config__secoes">
      <div className="tb-config__grupo">
        <div className="tb-config__rotulo">Aprovações</div>
        <Cartao dividido>
          <LinhaDeAjuste
            titulo="Modo de revisão"
            descricao="O Timobot analisa cada ação e pede confirmação quando algo for sensível"
            controle={
              <Selecao
                valor={preferencias.autoRevisao ? "auto" : "sempre"}
                aoMudar={(v) => void atualizarPreferencias({ autoRevisao: v === "auto" })}
                opcoes={[
                  { valor: "auto", rotulo: "Revisão automática" },
                  { valor: "sempre", rotulo: "Sempre perguntar" },
                ]}
              />
            }
          />
          <LinhaDeAjuste
            titulo="Perguntar depois de ler dados seus"
            descricao="Se o bot já leu um anexo, um aplicativo ou uma conta sua, ele pede licença antes de abrir outro site ou escrever nele"
            controle={
              <Chave
                rotulo="Perguntar depois de ler dados seus"
                ligada={preferencias.travaDeDados}
                aoMudar={(v) => void atualizarPreferencias({ travaDeDados: v })}
              />
            }
          />
        </Cartao>
      </div>

      <div className="tb-config__grupo">
        <div className="tb-config__rotulo">Segunda IA</div>
        <Cartao dividido>
          <div className="tb-segunda-ia" role="radiogroup" aria-label="Modo da segunda IA">
            {MODOS_SEGUNDA_IA.map((opcao) => {
              const ativa = modoSegundaIa === opcao.valor;
              return (
                <button
                  key={opcao.valor}
                  type="button"
                  role="radio"
                  aria-checked={ativa}
                  disabled={!podeMudar}
                  className={["tb-segunda-ia__opcao", ativa ? "tb-segunda-ia__opcao--ativa" : ""].filter(Boolean).join(" ")}
                  onClick={() => void atualizarPreferencias({ segundaIa: opcao.valor })}
                >
                  <span className="tb-segunda-ia__ponto" aria-hidden="true" />
                  <span className="tb-segunda-ia__texto">
                    <span className="tb-segunda-ia__linha-titulo">
                      <span className="tb-segunda-ia__titulo">{opcao.titulo}</span>
                      {opcao.padrao && <span className="tb-segunda-ia__selo">Padrão</span>}
                    </span>
                    <span className="tb-segunda-ia__desc">{opcao.descricao}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Cartao>
        <p className="tb-segunda-ia__nota">
          Compra, pagamento, senha, apagar, publicar, mandar mensagem para fora, mudar permissão, instalar programa e a trava de dados sempre perguntam.
        </p>
        <p className="tb-segunda-ia__nota">
          Quem confere é um modelo leve das IAs que você já ligou, de outra empresa quando dá. Ele vê o seu pedido e a ação, com as senhas escondidas.
        </p>
      </div>

      <div className="tb-config__grupo tb-config__grupo--solto">
        <div className="tb-config__rotulo">Exceções</div>
        <GrupoDeRegras acao="perguntar" titulo="Perguntar antes" />
        <GrupoDeRegras acao="nunca_perguntar" titulo="Nunca perguntar" />
      </div>

      <Cartao>
        <LinhaDeAjuste
          titulo="Permissões de aplicativos"
          descricao="Cada bot só enxerga os aplicativos que você ligar nele"
          controle={
            <Botao onClick={() => useLoja.setState({ modalConfiguracoes: null, modalConectores: true })}>
              Abrir aplicativos
            </Botao>
          }
        />
      </Cartao>
    </div>
  );
}

/** O que dá para liberar ou travar além dos aplicativos. */
const ACOES_COMUNS = [
  { padrao: "Write", descricao: "Criar arquivos na pasta do bot" },
  { padrao: "Edit", descricao: "Mudar arquivos na pasta do bot" },
  { padrao: "WebSearch", descricao: "Pesquisar na internet" },
  { padrao: "WebFetch", descricao: "Abrir páginas da internet" },
];

function GrupoDeRegras({ acao, titulo }: { acao: RegraPermissao["acao"]; titulo: string }) {
  const permissoes = useLoja((s) => s.permissoes);
  const conectores = useLoja((s) => s.conectores);
  const adicionarPermissao = useLoja((s) => s.adicionarPermissao);
  const removerPermissao = useLoja((s) => s.removerPermissao);

  const regras = permissoes.filter((p) => p.acao === acao);
  const jaTem = (padrao: string) => regras.some((r) => r.padrao === padrao && r.botId === null);
  const nova = (padrao: string, descricao: string) => () =>
    void adicionarPermissao({ botId: null, padrao, descricao, acao });

  const aplicativos = conectores.filter((c) => c.estado === "conectado" && c.padrao && !jaTem(c.padrao));
  const opcoes = [
    ...ACOES_COMUNS.filter((a) => !jaTem(a.padrao)).map((a) => ({
      rotulo: a.descricao,
      aoClicar: nova(a.padrao, a.descricao),
    })),
    ...(aplicativos.length > 0
      ? [
          {
            rotulo: "Tudo em um aplicativo",
            subitens: aplicativos.map((c) => ({
              rotulo: c.nome,
              icone: <MarcaApp conector={c} tamanho={18} />,
              aoClicar: nova(c.padrao!, `Tudo no ${c.nome}`),
            })),
          },
        ]
      : []),
  ];

  return (
    <Cartao dividido>
      <div className="tb-perm">
        {acao === "perguntar" ? (
          <PauseCircle size={19} className="tb-perm__selo tb-perm__selo--pausa" />
        ) : (
          <CheckCircle2 size={19} className="tb-perm__selo tb-perm__selo--ok" />
        )}
        <span>{titulo}</span>
      </div>
      {regras.map((r) => (
        <div key={r.id} className="tb-perm tb-perm--regra" title={r.padrao}>
          <span className="tb-perm__nome">{r.descricao || r.padrao}</span>
          <BotaoIcone rotulo={`Remover: ${r.descricao || r.padrao}`} tamanho={28} onClick={() => void removerPermissao(r.id)}>
            <Trash2 size={14} />
          </BotaoIcone>
        </div>
      ))}
      <Menu
        lado="bottom"
        alinhar="start"
        gatilho={
          <button type="button" className="tb-perm tb-perm--nova" disabled={opcoes.length === 0}>
            <Plus size={16} />
            <span>Adicionar regra</span>
          </button>
        }
        itens={opcoes}
      />
    </Cartao>
  );
}
