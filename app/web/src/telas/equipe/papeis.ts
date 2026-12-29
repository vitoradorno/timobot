import type { Papel } from "@comum/contas";

export const NOME_DO_PAPEL: Record<Papel, string> = { dono: "Dono", admin: "Administrador", membro: "Membro" };

export const O_QUE_PODE: Record<Papel, string> = {
  dono: "Tudo, inclusive apagar o espaço",
  admin: "Cuida de pessoas, chaves e aplicativos",
  membro: "Conversa, cria bots e rotinas",
};

const FORCA: Record<Papel, number> = { membro: 0, admin: 1, dono: 2 };

export const podeCuidar = (papel: Papel | undefined) => !!papel && FORCA[papel] >= FORCA.admin;

/** "há 2 h", "há 3 dias". Quem está com o app aberto agora aparece como "agora". */
export function vistoHa(iso: string | null, agora = Date.now()): string {
  if (!iso) return "ainda não entrou";
  const minutos = Math.floor((agora - new Date(iso).getTime()) / 60_000);
  if (minutos < 3) return "agora";
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias < 30) return dias === 1 ? "ontem" : `há ${dias} dias`;
  return `em ${new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" })}`;
}

/** "vence em 3 dias" */
export function venceEm(iso: string, agora = Date.now()): string {
  const horas = Math.ceil((new Date(iso).getTime() - agora) / 3_600_000);
  if (horas <= 0) return "venceu";
  if (horas === 1) return "vence em 1 hora";
  if (horas < 36) return `vence em ${horas} horas`;
  return `vence em ${Math.round(horas / 24)} dias`;
}

/** Papéis que alguém pode dar. Só dono faz outro dono. */
export const papeisQuePodeDar = (meu: Papel): Papel[] =>
  meu === "dono" ? ["membro", "admin", "dono"] : meu === "admin" ? ["membro", "admin"] : [];

export const podeMexerEm = (meu: Papel, dela: Papel) => podeCuidar(meu) && (dela !== "dono" || meu === "dono");

/** "1,8 GB" */
export function tamanhoEmDisco(bytes: number): string {
  const unidades = ["B", "KB", "MB", "GB", "TB"];
  let valor = bytes;
  let i = 0;
  while (valor >= 1000 && i < unidades.length - 1) {
    valor /= 1000;
    i++;
  }
  return `${valor.toLocaleString("pt-BR", { maximumFractionDigits: valor < 10 && i > 1 ? 1 : 0 })} ${unidades[i]}`;
}

/** "há 9 dias" */
export function tempoLigado(desde: string, agora = Date.now()): string {
  const minutos = Math.max(0, Math.floor((agora - new Date(desde).getTime()) / 60_000));
  if (minutos < 2) return "agora há pouco";
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}
