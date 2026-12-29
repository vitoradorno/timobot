import { Plus, Users } from "lucide-react";
import { BotaoIcone, type VarianteBotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { Menu } from "@/componentes/Menu";
import { useLoja } from "@/estado/loja";

const novoBot = () => useLoja.setState({ modalCriarBot: true });

/** O "+" da lateral. Com dois bots ou mais já dá para juntá-los, e ele pergunta qual dos dois. */
export function BotaoNovo({ variante, lado }: { variante: VarianteBotaoIcone; lado: "right" | "bottom" }) {
  const daParaAgrupar = useLoja((s) => s.bots.length >= 2);
  const rotulo = daParaAgrupar ? "Novo bot ou grupo" : "Novo bot";
  const botao = (
    <BotaoIcone rotulo={rotulo} variante={variante} tamanho={36} onClick={daParaAgrupar ? undefined : novoBot}>
      <Plus size={18} strokeWidth={1.6} />
    </BotaoIcone>
  );

  if (!daParaAgrupar) {
    return (
      <Dica texto={rotulo} teclas={["Alt", "N"]} lado={lado}>
        {botao}
      </Dica>
    );
  }
  return (
    <Menu
      gatilho={botao}
      dica={{ texto: rotulo, lado }}
      lado={lado}
      focarPrimeiro
      largura={200}
      itens={[
        {
          rotulo: "Novo bot",
          icone: <Plus size={14} />,
          direita: (
            <>
              <kbd className="tecla">Alt</kbd> <kbd className="tecla">N</kbd>
            </>
          ),
          aoClicar: novoBot,
        },
        { rotulo: "Novo grupo", icone: <Users size={14} />, aoClicar: () => useLoja.getState().editarGrupo(null) },
      ]}
    />
  );
}
