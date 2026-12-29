export function hostAutorizado(hostHeader: string | undefined | null, porta: number): boolean {
  if (!hostHeader) return false;
  const limpo = hostHeader.trim().toLowerCase();
  return limpo === `127.0.0.1:${porta}` || limpo === `localhost:${porta}`;
}

export function origemAutorizada(originHeader: string | undefined | null, porta: number): boolean {
  if (!originHeader) return true;
  const limpo = originHeader.trim().toLowerCase();
  return limpo === `http://127.0.0.1:${porta}` || limpo === `http://localhost:${porta}`;
}
