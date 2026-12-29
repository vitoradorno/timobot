import { RostoDoTimo } from "./pecas";

/** O servidor não respondeu ao abrir. Quem chamou continua tentando, e a tela some sozinha. */
export function SemServidor() {
  return (
    <div className="tb-sem-servidor" role="alert">
      <RostoDoTimo humor="triste" tamanho={84} />
      <h1>O Timobot não está respondendo</h1>
      <p>O servidor está desligado ou ainda está subindo. Assim que ele voltar, esta tela abre sozinha.</p>
    </div>
  );
}
