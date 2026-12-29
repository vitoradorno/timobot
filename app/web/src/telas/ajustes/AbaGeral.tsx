import { Copy } from "lucide-react";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Cartao } from "@/componentes/Cartao";
import { Chave } from "@/componentes/Chave";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { Selecao } from "@/componentes/Selecao";
import { useLoja } from "@/estado/loja";

export function AbaGeral() {
  const versao = useLoja((s) => s.versao);
  const preferencias = useLoja((s) => s.preferencias);
  const atualizarPreferencias = useLoja((s) => s.atualizarPreferencias);
  const notificar = useLoja((s) => s.notificar);

  return (
    <div className="tb-config__secoes">
      <div className="tb-config__grupo">
        <div className="tb-config__rotulo">Aparência</div>
        <Cartao dividido>
          <LinhaDeAjuste
            titulo="Tema"
            controle={
              <Selecao
                valor={preferencias.tema}
                aoMudar={(v) => void atualizarPreferencias({ tema: v as "sistema" | "claro" | "escuro" })}
                opcoes={[
                  { valor: "sistema", rotulo: "Seguir o sistema" },
                  { valor: "claro", rotulo: "Claro" },
                  { valor: "escuro", rotulo: "Escuro" },
                ]}
              />
            }
          />
          <LinhaDeAjuste
            titulo="Destaque"
            controle={
              <Selecao
                rotulo="Destaque"
                valor={preferencias.destaque}
                aoMudar={(v) => void atualizarPreferencias({ destaque: v as "bot" | "neutro" })}
                opcoes={[
                  { valor: "bot", rotulo: "Cor do Bot" },
                  { valor: "neutro", rotulo: "Sempre neutro" },
                ]}
              />
            }
          />
          <LinhaDeAjuste
            titulo="Barra lateral"
            controle={
              <Selecao
                valor={preferencias.lateral}
                aoMudar={(v) => void atualizarPreferencias({ lateral: v as "oculta" | "trilho" | "aberta" })}
                opcoes={[
                  { valor: "aberta", rotulo: "Aberta" },
                  { valor: "trilho", rotulo: "Trilho compacto" },
                  { valor: "oculta", rotulo: "Oculta" },
                ]}
              />
            }
          />
        </Cartao>
      </div>

      <div className="tb-config__grupo">
        <div className="tb-config__rotulo">Entrada</div>
        <Cartao dividido>
          <LinhaDeAjuste
            titulo="Verificar a ortografia ao digitar"
            controle={
              <Chave
                ligada={preferencias.corretor}
                rotulo="Verificar a ortografia ao digitar"
                aoMudar={(v) => void atualizarPreferencias({ corretor: v })}
              />
            }
          />
          <LinhaDeAjuste
            titulo="Enviar mensagem com"
            teclas={["Ctrl", "Enter"]}
            descricao="Quando ligado, Enter quebra linha e Ctrl+Enter envia"
            controle={
              <Chave
                ligada={!preferencias.enviarComEnter}
                rotulo="Enviar com Ctrl Enter"
                aoMudar={(v) => void atualizarPreferencias({ enviarComEnter: !v })}
              />
            }
          />
        </Cartao>
      </div>

      <div className="tb-config__grupo">
        <div className="tb-config__rotulo">Sobre</div>
        <Cartao>
          <LinhaDeAjuste
            titulo={
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span>Versão {versao}</span>
                <BotaoIcone
                  rotulo="Copiar versão"
                  tamanho={24}
                  onClick={() => {
                    void navigator.clipboard?.writeText(`Timobot ${versao}`);
                    notificar("Versão copiada", `Timobot ${versao}`);
                  }}
                >
                  <Copy size={13} />
                </BotaoIcone>
              </span>
            }
            descricao="Rodando localmente em 127.0.0.1"
          />
        </Cartao>
      </div>
    </div>
  );
}
