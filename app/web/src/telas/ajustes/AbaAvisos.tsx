import { useEffect, useState } from "react";
import { coresDoPersonagem, usarEscuro } from "@/avatar/tema";
import type { AparelhoComAviso } from "@comum/paravoce";
import { Avatar } from "@/avatar/Avatar";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { Chave } from "@/componentes/Chave";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { comCorpo } from "@/estado/api";
import { aparelhos, ligar, navegador, pedirAviso, remover, situacao, useInstalar, type Dados } from "@/estado/avisos";
import { nativo } from "../celular/AbaCelular";
import "./AbaAvisos.css";

const ajuda = {
  Firefox: "Clique no cadeado ao lado do endereço e remova o bloqueio de notificações.",
  Safari: "No Mac, abra Safari, Ajustes, Sites e Notificações. No iPhone, abra Ajustes, Notificações e Timobot.",
  Chrome: "Abra os controles ao lado do endereço, escolha Notificações e permita os avisos.",
  Edge: "Clique no cadeado ao lado do endereço e escolha Permitir em Notificações.",
  Navegador: "Nas permissões deste site, permita as notificações e atualize a página.",
};

/** "Horário de Brasília" em vez de "America/Sao_Paulo". */
function nomeDoFuso(fuso: string): string {
  try {
    const partes = new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, timeZoneName: "longGeneric" }).formatToParts();
    const nome = partes.find((p) => p.type === "timeZoneName")?.value;
    if (nome) return (nome[0]!.toUpperCase() + nome.slice(1)).replace(" Padrão ", " ");
  } catch { /* fuso que este navegador não conhece: mostra como veio */ }
  return fuso;
}

export function AbaAvisos() {
  const [dados, definir] = useState<Dados>();
  const [lista, listar] = useState<AparelhoComAviso[]>([]);
  const [erro, falha] = useState("");
  const [recado, dizer] = useState("");
  const [ocupado, ocupar] = useState(false);
  const convite = useInstalar(s => s.convite);
  const cores = coresDoPersonagem("preto", usarEscuro());
  async function fazer(acao: () => Promise<void>) {
    ocupar(true);
    falha("");
    dizer("");
    try { await acao(); }
    catch (e) { falha(e instanceof Error && !(e instanceof DOMException) ? e.message : "Não foi possível ajustar os avisos. Confira a permissão e tente de novo."); }
    finally { ocupar(false); }
  }
  async function carregar() {
    const [config, lista] = await Promise.all([pedirAviso<Dados>("chave"), aparelhos()]);
    definir(config);
    listar(lista);
  }
  useEffect(() => { void fazer(carregar); }, []);
  const alerta = erro && <div role="alert" className="tb-avisos__erro">{erro}{" "}
    <Botao tamanho="sm" onClick={() => void fazer(carregar)}>Tentar de novo</Botao></div>;
  if (!dados) return alerta || <div role="status" className="tb-avisos__espera"><span className="sr-only">Carregando avisos</span></div>;
  const p = dados.preferencias;
  const aqui = lista.find(a => a.atual);
  const estado = nativo() ? "android" : situacao();
  const ligado = estado === "pronto" && aqui && Notification.permission === "granted";
  const [titulo, descricao] = {
    inseguro: ["Abra um endereço seguro", "Use o endereço do Timobot que começa com https:// para receber avisos."],
    iphone: ["Instale no iPhone ou iPad", "1. Abra no Safari.\n2. Toque em Compartilhar e em Adicionar à Tela de Início.\n3. Abra o Timobot pelo novo ícone."],
    android: ["Avisos no aplicativo", "O aplicativo avisa sem passar pelo Google. Ligue neste aparelho e escolha abaixo o que avisar."],
    incompativel: ["Este navegador não recebe avisos", "Abra o Timobot em uma versão recente do Chrome, Safari, Edge ou Firefox."],
    bloqueado: ["O navegador bloqueou os avisos", ajuda[navegador()]],
    pronto: ligado ? ["Avisos ligados", "Você recebe avisos aqui, mesmo com o Timobot fechado."] :
      ["Receber avisos neste aparelho", "O Timo avisa quando terminar uma tarefa ou precisar de você, mesmo com o app fechado."],
  }[estado];
  const mudar = (valor: Partial<typeof p>) => fazer(async () => {
    const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone || dados.fuso;
    const preferencias = await pedirAviso<typeof p>("preferencias", comCorpo("PATCH", { ...valor, fuso }));
    definir({ ...dados, preferencias, fuso });
  });
  const chave = (k: Exclude<keyof typeof p, "inicio" | "fim">, titulo: string, descricao?: string) =>
    <LinhaDeAjuste titulo={titulo} descricao={descricao} controle={<Chave ligada={p[k]} rotulo={titulo}
      desabilitada={ocupado} aoMudar={v => void mudar({ [k]: v })} />} />;
  return <div className="tb-config__secoes tb-avisos" aria-busy={ocupado}>
    <Cartao dividido>
      <div className="tb-avisos__topo">
        <span aria-hidden="true"><Avatar forma="bolinha" cor={cores.corpo} corOlho={cores.olho} tamanho={44} humor={ligado ? "feliz" : estado === "pronto" || estado === "android" ? "atento" : "dormindo"} /></span>
        <div><strong>{titulo}</strong><p>{descricao}</p>
          {estado === "pronto" && <Botao variante={ligado ? "contorno" : "primario"} disabled={ocupado}
            onClick={() => void fazer(async () => {
              if (ligado) {
                await pedirAviso("teste", comCorpo("POST", { id: aqui.id }));
                dizer("Aviso enviado. Confira as notificações deste aparelho.");
              } else {
                await ligar(dados.chave);
                listar(await aparelhos());
              }
            })}>{ligado ? "Mandar um aviso de teste" : "Ligar avisos"}</Botao>}
          {estado === "android" && <a href="timobot://avisos">Ligar ou desligar neste aparelho</a>}
          {estado === "bloqueado" && <Botao onClick={() => void fazer(carregar)}>Já desbloqueei</Botao>}
          <div role="status">{recado}</div>
        </div>
      </div>
      {convite && <LinhaDeAjuste titulo="Timobot como aplicativo" controle={<Botao onClick={() => void fazer(async () => {
        await convite.prompt();
        useInstalar.setState({ convite: null });
      })}>Instalar</Botao>} />}
    </Cartao>
    {alerta}
    <div className="tb-config__grupo"><div className="tb-config__rotulo">Quando avisar</div>
      <Cartao dividido>
        {chave("pedidos", "Um bot precisa de mim", "Perguntas, aprovações e pedidos de ajuda")}
        {chave("respostas", "Uma resposta ficou pronta", "Quando eu sair ou a tarefa levar mais de 15 segundos")}
        {chave("rotinas", "Novidades e falhas de rotinas")}
      </Cartao>
    </div>
    <div className="tb-config__grupo"><div className="tb-config__rotulo">Som e privacidade</div>
      <Cartao dividido>
        {chave("texto", "Mostrar o texto", "Com a opção desligada, aparece só quem falou.")}
        {chave("som", "Tocar som")}
        {chave("silencio", "Horário de silêncio", p.silencio ? nomeDoFuso(dados.fuso) : undefined)}
        {p.silencio && <>
          <div className="tb-avisos__horas">{(["inicio", "fim"] as const).map(k =>
            <label key={k}>{k === "inicio" ? "Das" : "Até"} <input type="time" key={p[k]} defaultValue={p[k]}
              disabled={ocupado} onBlur={e => {
                const v = e.currentTarget.value;
                e.currentTarget.value = p[k];
                if (v && v !== p[k]) void mudar({ [k]: v });
              }} /></label>)}</div>
          {chave("excecao", "Mesmo assim, avisar se um bot estiver esperando por mim")}
        </>}
      </Cartao>
    </div>
    {estado !== "android" && <div className="tb-config__grupo"><div className="tb-config__rotulo">Aparelhos</div>
      {lista.length ? <Cartao dividido>{lista.map(a => <LinhaDeAjuste key={a.id} titulo={a.aparelho}
        descricao={a.atual ? "Este aparelho" : "Desde " + new Date(a.criadoEm).toLocaleDateString("pt-BR")}
        controle={<Botao tamanho="sm" disabled={ocupado} aria-label={"Desligar avisos em " + a.aparelho}
          onClick={() => void fazer(async () => { await remover(a); listar(await aparelhos()); })}>Desligar</Botao>} />)}</Cartao>
        : <p className="tb-config__nota">Quando você ligar os avisos, seus aparelhos aparecem aqui.</p>}
    </div>}
  </div>;
}
