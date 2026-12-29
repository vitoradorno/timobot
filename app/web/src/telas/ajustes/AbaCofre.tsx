import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Segredo } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo } from "@/componentes/Campo";
import { Cartao } from "@/componentes/Cartao";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { Dica } from "@/componentes/Dica";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { useLoja } from "@/estado/loja";
import { formatarDataCurta } from "@/estado/util";
import "./AbaCofre.css";

export function AbaCofre() {
  const segredos = useLoja((s) => s.segredos);
  const removerSegredo = useLoja((s) => s.removerSegredo);
  const carregarCofre = useLoja((s) => s.carregarCofre);
  /** "nova" ou o id da conta que está sendo alterada */
  const [aberta, setAberta] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<Segredo | null>(null);

  useEffect(() => {
    void carregarCofre();
  }, [carregarCofre]);

  return (
    <div className="tb-cofre">
      <div className="tb-cofre__topo">
        <p>
          Contas para os bots entrarem em sites por você. A senha fica cifrada nesta máquina, vai direto para a página e
          nunca aparece de volta, nem para você nem para o bot.
        </p>
        <Botao variante="primario" icone={<Plus size={14} />} disabled={aberta !== null} onClick={() => setAberta("nova")}>
          Adicionar conta
        </Botao>
      </div>

      {aberta === "nova" && (
        <Cartao>
          <FormularioDeConta conta={null} aoFechar={() => setAberta(null)} />
        </Cartao>
      )}

      {segredos.length > 0 ? (
        <Cartao dividido>
          {segredos.map((s) =>
            aberta === s.id ? (
              <FormularioDeConta key={s.id} conta={s} aoFechar={() => setAberta(null)} />
            ) : (
              <LinhaDeAjuste
                key={s.id}
                titulo={s.nome}
                descricao={[
                  s.site ? s.site !== s.nome && s.site : "Falta dizer o site: nenhum bot usa ainda",
                  s.usuario,
                  `Guardada em ${formatarDataCurta(s.atualizadoEm)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                controle={
                  <>
                    <Dica texto="Alterar">
                      <BotaoIcone rotulo={`Alterar ${s.nome}`} tamanho={28} onClick={() => setAberta(s.id)}>
                        <Pencil size={14} />
                      </BotaoIcone>
                    </Dica>
                    <Dica texto="Excluir">
                      <BotaoIcone rotulo={`Excluir ${s.nome}`} tamanho={28} onClick={() => setExcluindo(s)}>
                        <Trash2 size={14} />
                      </BotaoIcone>
                    </Dica>
                  </>
                }
              />
            ),
          )}
        </Cartao>
      ) : (
        aberta === null && (
          <div className="tb-cofre__vazio">
            <strong>Nenhuma conta guardada</strong>
            <span>Guarde uma aqui, ou deixe o bot pedir quando precisar entrar em um site</span>
          </div>
        )
      )}

      {excluindo && (
        <DialogoConfirmar
          titulo={`Excluir a conta ${excluindo.nome}?`}
          texto="A senha sai do cofre e não dá para recuperar. Se um bot precisar dela de novo, ele pede para você digitar."
          acao="Excluir"
          perigo
          aoConfirmar={() => void removerSegredo(excluindo.id)}
          aoFechar={() => setExcluindo(null)}
        />
      )}
    </div>
  );
}

/** O nome que o servidor dá quando a pessoa não escolhe nenhum. */
function nomeAutomatico({ nome, site, usuario }: Segredo): boolean {
  return nome === site || nome === `${site} (${usuario || "outra conta"})`;
}

/** Conta nova ou alteração de uma que já existe. A senha guardada nunca volta para cá: em branco, continua a mesma. */
function FormularioDeConta({ conta, aoFechar }: { conta: Segredo | null; aoFechar: () => void }) {
  const guardarSegredo = useLoja((s) => s.guardarSegredo);
  const [site, setSite] = useState(conta?.site ?? "");
  const [usuario, setUsuario] = useState(conta?.usuario ?? "");
  const [valor, setValor] = useState("");
  const [nome, setNome] = useState(conta && !nomeAutomatico(conta) ? conta.nome : "");
  const [guardando, setGuardando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    const falha = await guardarSegredo(
      { site: site.trim(), usuario: usuario.trim(), valor, nome: nome.trim() },
      conta?.id,
    );
    setGuardando(false);
    if (falha === null) aoFechar();
    else setErro(falha);
  };

  return (
    <form className="tb-conta" autoComplete="off" onSubmit={(e) => void guardar(e)}>
      <label className="tb-conta__campo">
        <span>Site</span>
        <Campo
          autoFocus={!conta}
          placeholder="instagram.com"
          autoCapitalize="none"
          spellCheck={false}
          value={site}
          onChange={(e) => setSite(e.target.value)}
        />
      </label>
      <label className="tb-conta__campo">
        <span>Usuário ou e-mail</span>
        <Campo autoCapitalize="none" spellCheck={false} value={usuario} onChange={(e) => setUsuario(e.target.value)} />
      </label>
      <label className="tb-conta__campo">
        <span>{conta ? "Senha nova" : "Senha"}</span>
        <Campo
          autoFocus={conta !== null}
          type="password"
          autoComplete="one-time-code"
          placeholder={conta ? "Em branco, continua a mesma" : ""}
          value={valor}
          onChange={(e) => setValor(e.target.value)}
        />
      </label>
      <label className="tb-conta__campo">
        <span>Nome (opcional)</span>
        <Campo placeholder="Se houver outra deste site" value={nome} onChange={(e) => setNome(e.target.value)} />
      </label>
      {erro && (
        <p className="tb-conta__erro" role="alert">
          {erro}
        </p>
      )}
      <div className="tb-conta__acoes">
        <Botao variante="fantasma" onClick={aoFechar}>
          Cancelar
        </Botao>
        <Botao type="submit" variante="primario" disabled={guardando || !site.trim() || (!conta && !valor)}>
          Guardar
        </Botao>
      </div>
    </form>
  );
}
