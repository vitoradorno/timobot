/** Três quadradinhos e um "+": o botão de conectar aplicativos. */
export function IconeApps({ tamanho = 16 }: { tamanho?: number }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="1.7" y="1.7" width="4.9" height="4.9" rx="1.2" />
      <rect x="9.4" y="1.7" width="4.9" height="4.9" rx="1.2" />
      <rect x="1.7" y="9.4" width="4.9" height="4.9" rx="1.2" />
      <path d="M11.85 9.4v4.9M9.4 11.85h4.9" />
    </svg>
  );
}
