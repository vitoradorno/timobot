import { useState } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import type { Bot } from "@comum/tipos";
import { CORES, FORMAS, NOME_DA_FORMA } from "@/avatar/formas";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo, AreaTexto } from "@/componentes/Campo";
import { Cartao } from "@/componentes/Cartao";
import { CartaoComputador } from "@/componentes/CartaoComputador";
import { Chave } from "@/componentes/Chave";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { SeletorDeIa } from "@/componentes/ia/SeletorDeIa";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { MarcaApp } from "@/componentes/MarcaApp";
import { SeletorVoz } from "@/componentes/SeletorVoz";
import { useLoja } from "@/estado/loja";
import { podeUsarAplicativos } from "@/estado/util";

export function Ajustes({ bot, admin }: { bot: Bot; admin: boolean }) {
  const atualizar = useLoja(s => s.atualizarBot);
  const excluirBot = useLoja(s => s.excluirBot);
  const abrirPaginaBot = useLoja(s => s.abrirPaginaBot);
  const conectores = useLoja(s => s.conectores);
  const [regra, mudar] = useState("");
  const [excluindo, setExcluindo] = useState(false);
  const apps = conectores.filter(c => c.estado === "conectado" && (c.origem === "mcp" || podeUsarAplicativos(bot.motor)));
  function salvar(campo: "nome" | "resumo" | "instrucoes", valor: string) {
    if (valor.trim() !== bot[campo] && (campo !== "nome" || valor.trim())) {
      void atualizar(bot.id, { [campo]: valor.trim() });
    }
  }
  return <>
    <Cartao dividido>
      <LinhaDeAjuste titulo="Inteligência" descricao="No automático, usa a IA do espaço" controle={<SeletorDeIa bot={bot} />} />
      <LinhaDeAjuste titulo="Iniciativa própria" descricao="Procura pendências e avisa quando encontra algo útil."
        controle={<Chave ligada={bot.iniciativa} rotulo="Iniciativa própria" aoMudar={iniciativa => void atualizar(bot.id, { iniciativa })} />} />
      <LinhaDeAjuste titulo="Voz" controle={<SeletorVoz bot={bot} aoMudar={voz => void atualizar(bot.id, { voz })} />} />
    </Cartao>
    <CartaoComputador bot={bot} grande />
    <Cartao dividido>
      <details>
        <summary>Nome, rosto e instruções <ChevronDown size={16} /></summary>
        <div className="tb-saber__campos">
          <div className="tb-saber__rosto">
            <span>Rosto</span>
            <div className="tb-saber__formas" role="group" aria-label="Forma do bot">
              {FORMAS.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-label={NOME_DA_FORMA[f]}
                  aria-pressed={f === bot.forma}
                  className="tb-saber__forma-btn"
                  onClick={() => void atualizar(bot.id, { forma: f })}
                >
                  <AvatarBot forma={f} cor={bot.cor} tamanho={30} humor="descanso" reage={false} anel={f === bot.forma ? "forte" : "nenhum"} />
                </button>
              ))}
            </div>
            <div className="tb-saber__cores" role="radiogroup" aria-label="Cor do bot">
              {CORES.map((c) => {
                const selecionada = c.id === bot.cor;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={selecionada}
                    aria-label={c.nome}
                    title={c.nome}
                    className={["tb-saber__cor-btn", selecionada ? "tb-saber__cor-btn--ativa" : ""].join(" ")}
                    onClick={() => void atualizar(bot.id, { cor: c.id })}
                  >
                    <span className="tb-saber__cor-bola" style={{ background: c.hex }} />
                  </button>
                );
              })}
            </div>
          </div>
          <label>Nome<Campo key={bot.nome} defaultValue={bot.nome} onBlur={e => {
            if (!e.target.value.trim()) e.target.value = bot.nome;
            salvar("nome", e.target.value);
          }} /></label>
          <label>O que faz<Campo key={bot.resumo} defaultValue={bot.resumo} onBlur={e => salvar("resumo", e.target.value)} /></label>
          <label>Instruções<AreaTexto key={bot.instrucoes} defaultValue={bot.instrucoes} onBlur={e => salvar("instrucoes", e.target.value)} /></label>
        </div>
      </details>
      <details>
        <summary>Regras <ChevronDown size={16} /></summary>
        <div className="tb-saber__campos">
          {bot.regras.map((r,i) => <div key={i} className="tb-saber__linha">
            <span>{r}</span>
            <BotaoIcone rotulo="Remover regra" onClick={() => void atualizar(bot.id, { regras: bot.regras.filter((_, j) => i !== j) })}>
              <Trash2 size={16} />
            </BotaoIcone>
          </div>)}
          <form className="tb-saber__linha" onSubmit={e => {
            e.preventDefault();
            if (!regra.trim()) return;
            void atualizar(bot.id, { regras: [...bot.regras, regra.trim()] });
            mudar("");
          }}>
            <Campo aria-label="Nova regra" placeholder="Ex. Confirme antes de enviar" value={regra} onChange={e => mudar(e.target.value)} />
            <Botao type="submit" disabled={!regra.trim()}>Adicionar</Botao>
          </form>
        </div>
      </details>
      {admin && <details>
        <summary>Aplicativos <ChevronDown size={16} /></summary>
        {apps.map(c => <LinhaDeAjuste key={c.id} icone={<MarcaApp conector={c} tamanho={32} />} titulo={c.nome}
          descricao={c.descricao} controle={<Chave ligada={bot.conectores.includes(c.id)} rotulo={"Usar " + c.nome}
            aoMudar={v => void atualizar(bot.id, { conectores: v ? [...bot.conectores, c.id] : bot.conectores.filter(id => id !== c.id) })} />} />)}
        <div className="tb-saber__campos"><Botao onClick={() => useLoja.setState({ modalConectores: true })}>Conectar aplicativos</Botao></div>
      </details>}
    </Cartao>
    {!bot.principal && (
      <Cartao dividido>
        <LinhaDeAjuste
          titulo={bot.oculto ? "Bot oculto da barra lateral" : "Ocultar da barra lateral"}
          descricao={bot.oculto ? "Ainda aparece na busca e em Bots ocultos." : "Sai da lista principal, sem apagar conversas nem memórias."}
          controle={
            <Botao variante="secundario" onClick={() => void atualizar(bot.id, { oculto: !bot.oculto })}>
              {bot.oculto ? "Mostrar na barra lateral" : "Ocultar"}
            </Botao>
          }
        />
        {admin && (
          <LinhaDeAjuste
            titulo="Excluir este bot"
            descricao="Apaga a conversa, as memórias e as rotinas deste bot."
            controle={
              <Botao variante="perigo" onClick={() => setExcluindo(true)}>
                Excluir
              </Botao>
            }
          />
        )}
      </Cartao>
    )}
    {excluindo && (
      <DialogoConfirmar
        titulo={`Excluir ${bot.nome}?`}
        texto="A conversa, as memórias e as rotinas deste bot somem deste espaço."
        acao="Excluir"
        perigo
        aoConfirmar={() => {
          abrirPaginaBot(null);
          void excluirBot(bot.id);
        }}
        aoFechar={() => setExcluindo(false)}
      />
    )}
  </>;
}
