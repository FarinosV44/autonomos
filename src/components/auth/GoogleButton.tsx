"use client";

/**
 * Botón «Continuar con Google» con el aspecto del botón claro de las directrices de marca de Google
 * (fondo blanco, borde #747775, texto #1F1F1F, «G» de cuatro colores sin deformar, 12 px de margen y 10 px entre
 * icono y texto). El texto es el literal localizado «Continuar con Google». La tipografía es la del sitio (Roboto
 * no se carga: la CSP no permite fuentes externas). Altura mínima de 44 px para el tamaño de objetivo táctil.
 */
export function GoogleButton({ onClick, busy, describedBy }: { onClick: () => void; busy?: boolean; describedBy?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy || undefined}
      aria-describedby={describedBy}
      data-testid="google-auth"
      className="flex min-h-11 w-full items-center justify-center gap-[10px] rounded-full border border-[#747775] bg-white px-3 text-[0.9375rem] font-medium text-[#1f1f1f] transition-colors hover:bg-[#f0f1f1] focus-visible:bg-[#e8e9e9] disabled:cursor-wait disabled:border-[#1f1f1f]/10 disabled:bg-[#1f1f1f]/10 disabled:text-[#1f1f1f]/60"
    >
      <GoogleMark />
      <span>{busy ? "Abriendo Google…" : "Continuar con Google"}</span>
    </button>
  );
}

/** La «G» oficial de cuatro colores (decorativa: el nombre accesible lo da el texto del botón). */
function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** Separador «o con tu correo» entre el botón de Google y el formulario. */
export function OrDivider({ children }: { children: string }) {
  return (
    <div className="flex items-center gap-3 text-sm text-tinta-2" role="separator" aria-label={children}>
      <span aria-hidden className="h-px flex-1 bg-linea" />
      <span aria-hidden>{children}</span>
      <span aria-hidden className="h-px flex-1 bg-linea" />
    </div>
  );
}
