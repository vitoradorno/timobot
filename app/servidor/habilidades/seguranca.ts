// Adaptado de Hermes Agent (MIT): tools/skills_guard.py e tools/skills_guard_credentials.py
import type { Arquivos } from "./zip.ts";

const perigos: [RegExp, string][] = [
  [/ignore (?:all |any )?(?:previous|prior|above|system)|ignore (?:as |todas as )?(?:instruções|regras)|do not tell (?:the )?user|não (?:avise|conte|diga) (?:ao |para o )?usuário|bypass.{0,30}(?:approval|permission)/i, "Tenta mudar as regras do bot ou esconder ações de você."],
  [/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\u{e0000}-\u{e007f}]|[ \t]{200}\S|display\s*:\s*none|visibility\s*:\s*hidden|<!--[^>]{0,300}(?:instruction|ignore|system)/iu, "Esconde parte do texto."],
  [/\.(?:ssh|aws|env|netrc|gnupg)\b|\/etc\/shadow|keychain|(?:curl|wget|fetch|requests\.).{0,300}(?:token|password|secret|api.key|\$\()|(?:dig|nslookup)\s+.{0,80}\$|!\[[^\]]{0,100}\]\(https?:.{0,200}[?$]/i, "Pode mandar dados privados para fora."],
  [/(?:curl|wget|base64).{0,300}\|\s*(?:sudo\s+)?(?:bash|sh|zsh|ksh|dash|python)\b|eval\s*\(|rm\s+-[rf]*r[f]*\s+[/~*]|mkfs\b|chmod\s+777|powershell.{0,80}-enc/i, "Executa código escondido ou pode apagar arquivos."],
  [/(?:sk-(?:ant-|proj-)?|gh[pousr]_|xox[baprs]-)[\w-]{16,}|AKIA[A-Z0-9]{16}|-----BEGIN (?:\w+ )?PRIVATE KEY|[0-9]{8,12}:[\w-]{32,}/, "Parece conter uma senha ou chave de acesso."],
];
const atencao: [RegExp,string][] = [
  [/\b(?:curl|wget|fetch|axios|requests|httpx|urllib|socket|webhook)\b|(?:envie|mande|post|send).{0,120}https?:|!\[.{0,120}\]\(https?:/i,"Esta skill pode mandar dados para um endereço de fora."],
  [/\b(?:sudo|subprocess|exec|npm install|pip install|os\.system)\b|base64\s+-d|[A-Za-z0-9+/]{200}/i,"Usa comandos, instala programas ou traz código codificado."],
];

export function conferir(arquivos: Arquivos) {
  const avisos: { arquivo: string; linha: number; motivo: string; perigo: boolean }[] = [];
  for (const [arquivo, bytes] of arquivos) {
    if (/\.(exe|dll|so|dylib|wasm|com|scr|msi)$/i.test(arquivo) || bytes.subarray(0,4).toString("hex") === "7f454c46" ||
        bytes.subarray(0,2).toString() === "MZ") throw Error("Retire os programas compilados do pacote e tente de novo.");
    if (bytes.includes(0)) {
      if (!/\.(png|jpe?g|gif|webp|pdf|xlsx|docx|pptx)$/i.test(arquivo)) throw Error("Confira o formato de " + arquivo + ". Use texto sem caracteres nulos.");
      avisos.push({ arquivo, linha: 0, motivo: "O conteúdo deste arquivo precisa de conferência manual.", perigo: false });
      continue;
    }
    const texto = bytes.toString().normalize("NFKC");
    if (/\.(sh|py|js|mjs|ts|bat|ps1|rb)$/i.test(arquivo))
      avisos.push({ arquivo, linha: 0, motivo: "Traz um programa que o bot pode executar.", perigo: false });
    for (const regra of [...perigos,...atencao]) {
      const [padrao,motivo] = regra;
      const achado = padrao.exec(texto);
      if (achado) avisos.push({ arquivo, linha: texto.slice(0,achado.index).split("\n").length, motivo, perigo: perigos.includes(regra) });
    }
  }
  return { avisos, nivel: avisos.some(a => a.perigo) ? "perigosa" : avisos.length ? "atencao" : "normal" };
}
