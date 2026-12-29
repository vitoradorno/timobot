// O Timobot num domínio da pessoa: o que se vê em cada passo, do "só nesta máquina" ao "no ar".
import { useEffect, useState, type ReactNode } from "react";
import type { EstadoDoEndereco, FaseDoEndereco } from "@comum/instalacao";
import { Botao } from "@/componentes/Botao";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { instalacao } from "@/estado/instalacao";
import { Comando, Situacao } from "./endereco/pecas";
import { FormularioEndereco } from "./endereco/Formulario";
import { PassosDoDns } from "./endereco/PassosDoDns";
import { vistoHa } from "./papeis";
import { Erro, Lista, Secao, useBusca } from "./pecas";
import "./endereco/endereco.css";

const ANDANDO: FaseDoEndereco[] = ["esperando_dns", "dns_errado", "ligando"];

export function CartaoEndereco() {
  const busca = useBusca(instalacao.endereco);
  const [formulario, setFormulario] = useState<"direto" | "tunel" | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [desligando, setDesligando] = useState(false);
  const { buscar, dados } = busca;
  const andando = dados !== null && ANDANDO.includes(dados.fase);

  // A tela confere sozinha; parada, só de vez em quando, para ver o que outra pessoa mudou.
  useEffect(() => {
    const relogio = window.setInterval(buscar, andando ? 2500 : 20_000);
    return () => window.clearInterval(relogio);
  }, [andando, buscar]);

  const agir = async (pedir: () => Promise<EstadoDoEndereco>) => {
    setErro(null);
    setOcupado(true);
    try {
      const novo = await pedir();
      busca.trocar(() => novo);
      return true;
    } catch (e) {
      setErro((e as Error).message);
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const abrir = (modo: "direto" | "tunel") => {
    setErro(null);
    setFormulario(modo);
  };

  return (
    <Secao titulo="Endereço">
      <Lista busca={busca} linhas={1}>
        {(e) =>
          formulario ? (
            <FormularioEndereco
              estado={e}
              modo={formulario}
              ocupado={ocupado}
              erro={erro}
              aoMudarModo={abrir}
              aoFechar={() => setFormulario(null)}
              aoPedir={async (pedido) => (await agir(() => instalacao.pedirEndereco(pedido))) && setFormulario(null)}
            />
          ) : (
            <div className="tb-end" data-fase={e.fase}>
              <Conteudo
                e={e}
                ocupado={ocupado}
                abrir={abrir}
                conferir={() => void agir(instalacao.conferirEndereco)}
                desistir={() => void agir(instalacao.desistirDoEndereco)}
                tentar={() => void agir(() => instalacao.pedirEndereco({ dominio: e.dominio ?? "", modo: e.modo }))}
                desligar={() => setDesligando(true)}
              />
              <Erro>{erro}</Erro>
            </div>
          )
        }
      </Lista>
      {dados && busca.erro && (
        <p className="tb-config__nota" role="status">
          Sem resposta do servidor. Tentando de novo.
        </p>
      )}
      {!formulario && dados?.fase === "sem" && (
        <p className="tb-config__nota">Para o time entrar de outro computador ou do celular, ligue um endereço seu.</p>
      )}
      {desligando && dados && (
        <DialogoConfirmar
          titulo="Desligar o endereço?"
          texto={
            window.location.hostname === dados.dominio
              ? "Esta tela para de funcionar na hora. Depois disso, o Timobot só abre na própria máquina."
              : "Quem entra por ele deixa de conseguir. O Timobot continua abrindo na própria máquina."
          }
          acao="Desligar"
          perigo
          aoConfirmar={() => void agir(instalacao.desligarEndereco)}
          aoFechar={() => setDesligando(false)}
        />
      )}
    </Secao>
  );
}

interface PropsConteudo {
  e: EstadoDoEndereco;
  ocupado: boolean;
  abrir: (modo: "direto" | "tunel") => void;
  conferir: () => void;
  desistir: () => void;
  tentar: () => void;
  desligar: () => void;
}

function Conteudo({ e, ocupado, abrir, conferir, desistir, tentar, desligar }: PropsConteudo) {
  if (e.fase === "sem") {
    return (
      <Situacao
        humor="atento"
        titulo="Só abre nesta máquina"
        texto={`http://localhost:${e.porta}`}
        acao={<Botao variante="primario" onClick={() => abrir("direto")}>Usar um domínio</Botao>}
      />
    );
  }

  if (e.fase === "pronto") {
    return (
      <>
        <Situacao
          tom="verde"
          humor="feliz"
          titulo="No ar"
          texto={e.fixo ? "Definido na configuração do servidor (TIMOBOT_ENDERECO)." : "Convide o time na aba Equipe."}
        />
        <Comando texto={e.endereco!} abre />
        {e.semConfirmacaoDeFora && (
          <p className="tb-end__alerta">Não consegui testar de fora. Abra o endereço no celular, com o Wi-Fi desligado.</p>
        )}
        {!e.fixo && (
          <div className="tb-end__botoes">
            <Botao onClick={() => abrir(e.modo)}>Trocar</Botao>
            <Botao variante="perigo" disabled={ocupado} onClick={desligar}>
              Desligar
            </Botao>
          </div>
        )}
      </>
    );
  }

  // Trocando de domínio, o que já valia continua valendo até o novo ficar pronto.
  const anterior = e.endereco && new URL(e.endereco).hostname !== e.dominio ? e.endereco : null;
  // Sozinho, o botão precisa de corpo; ao lado de outro, fica discreto.
  const sair = (
    <Botao variante={e.fase === "ligando" ? "secundario" : "fantasma"} disabled={ocupado} onClick={desistir}>
      {anterior ? "Manter o atual" : "Cancelar"}
    </Botao>
  );
  const aviso = anterior && <p className="tb-end__nota">{anterior} continua valendo enquanto isso.</p>;

  if (e.fase === "ligando") {
    return (
      <>
        <Situacao humor="preparando" titulo={e.modo === "tunel" ? "Ligando o túnel" : "Ligando o HTTPS"} sobre={e.dominio} texto={e.texto} />
        <div className="tb-end__andando" role="progressbar" aria-label="Ligando">
          <i />
        </div>
        <p className="tb-end__nota">Costuma levar menos de um minuto. Pode fechar esta janela.</p>
        {aviso}
        <div className="tb-end__botoes">{sair}</div>
      </>
    );
  }

  const conferido = e.conferidoEm && <span className="tb-end__quando">Conferido {vistoHa(e.conferidoEm)}</span>;

  if (e.modo === "direto" && (e.fase === "esperando_dns" || e.fase === "dns_errado")) {
    return (
      <>
        <Situacao
          humor={e.fase === "dns_errado" ? "triste" : "esperando"}
          tom={e.fase === "dns_errado" ? "ambar" : "neutro"}
          titulo={e.fase === "dns_errado" ? "O DNS aponta para outro lugar" : "Esperando o DNS"}
          sobre={e.dominio}
          texto={e.texto}
        />
        <PassosDoDns estado={e} />
        {aviso}
        <div className="tb-end__botoes">
          <Botao disabled={ocupado} onClick={conferir}>
            Conferir agora
          </Botao>
          {sair}
          {conferido}
        </div>
      </>
    );
  }

  const problema = PROBLEMAS[e.modo === "tunel" && e.fase === "dns_errado" ? "rota" : e.fase];
  return (
    <>
      <Situacao humor="triste" tom={problema.tom} titulo={problema.titulo} sobre={e.dominio} texto={e.texto} />
      {problema.ajuda?.(e)}
      {aviso}
      <div className="tb-end__botoes">
        <Botao variante="primario" disabled={ocupado} onClick={e.fase === "dns_errado" ? conferir : tentar}>
          {e.fase === "dns_errado" ? "Conferir agora" : "Tentar de novo"}
        </Botao>
        {e.modo === "direto" && (e.fase === "portas_fechadas" || e.fase === "porta_ocupada" || e.fase === "falhou") && (
          <Botao onClick={() => abrir("tunel")}>Usar o túnel</Botao>
        )}
        {e.modo === "tunel" && <Botao onClick={() => abrir("tunel")}>Trocar o código</Botao>}
        {sair}
      </div>
    </>
  );
}

interface Problema {
  titulo: string;
  tom: "ambar" | "vermelho";
  ajuda?: (e: EstadoDoEndereco) => ReactNode;
}

const PROBLEMAS: Record<string, Problema> = {
  portas_fechadas: {
    titulo: "Portas fechadas",
    tom: "ambar",
    ajuda: () => (
      <ol className="tb-end__passos">
        <li>No painel de quem hospeda a máquina (Oracle, AWS, Azure, Google), libere a entrada TCP nas portas 80 e 443.</li>
        <li>
          Na própria máquina, libere também. Na maioria dos Linux:
          <Comando texto="sudo ufw allow 80,443/tcp" />
          Na Oracle, que usa iptables:
          <Comando texto="sudo iptables -I INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT && sudo netfilter-persistent save" />
        </li>
        <li>Em casa, encaminhe as portas 80 e 443 no roteador. Se não der, use o túnel.</li>
      </ol>
    ),
  },
  porta_ocupada: {
    titulo: "Porta ocupada",
    tom: "ambar",
    ajuda: () => (
      <ol className="tb-end__passos">
        <li>
          Veja quem é. Costuma ser Apache ou nginx:
          <Comando texto="sudo ss -ltnp '( sport = :80 or sport = :443 )'" />
        </li>
        <li>Desligue esse programa e tente de novo. Ou use o túnel, que não precisa de porta.</li>
      </ol>
    ),
  },
  certificado_recusado: { titulo: "O certificado não saiu", tom: "vermelho" },
  sem_docker: {
    titulo: "Falta o Docker",
    tom: "ambar",
    ajuda: () => (
      <p className="tb-end__nota">
        Instale pelo passo a passo oficial, em{" "}
        <a href="https://docs.docker.com/engine/install/" target="_blank" rel="noreferrer">
          docs.docker.com
        </a>
        . Depois volte aqui.
      </p>
    ),
  },
  falhou: { titulo: "Não deu certo", tom: "vermelho" },
  rota: {
    titulo: "Falta apontar o túnel",
    tom: "ambar",
    ajuda: (e) => (
      <ol className="tb-end__passos">
        <li>
          No painel da Cloudflare, abra o seu túnel e adicione um nome público: <strong>{e.dominio}</strong>.
        </li>
        <li>
          Em serviço, escolha HTTP e escreva:
          <Comando texto={`localhost:${e.porta}`} />
        </li>
      </ol>
    ),
  },
};
