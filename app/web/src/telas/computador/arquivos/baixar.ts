/** Baixa sem sair da página nem abrir outra aba. */
export function baixar(endereco: string, nome: string) {
  const link = document.createElement("a");
  link.href = endereco;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
}
