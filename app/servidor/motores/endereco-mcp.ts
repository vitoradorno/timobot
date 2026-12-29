export function extrairCodigoMcp(mcpUrl: string): string {
  const idx = mcpUrl.lastIndexOf("/");
  return idx >= 0 ? mcpUrl.slice(idx + 1) : mcpUrl;
}

export function montarUrlMcp(mcpUrlOriginal: string, novoCodigo: string): string {
  const idx = mcpUrlOriginal.lastIndexOf("/");
  return idx >= 0 ? `${mcpUrlOriginal.slice(0, idx + 1)}${novoCodigo}` : mcpUrlOriginal;
}
