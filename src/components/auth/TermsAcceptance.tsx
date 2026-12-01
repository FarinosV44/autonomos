"use client";

import { CheckField } from "@/components/ui/Form";

const LINK = "text-cuadra underline underline-offset-2";

/**
 * Casilla única de aceptación al crear una cuenta (por correo o con Google): condiciones de contratación y aviso
 * legal, más la política de privacidad. Los enlaces abren en pestaña nueva para no perder lo escrito.
 */
export function TermsAcceptance({ checked, onChange, error, inputRef }: { checked: boolean; onChange: (v: boolean) => void; error?: string | null; inputRef?: (el: HTMLInputElement | null) => void }) {
  const ext = (href: string, text: string) => (
    <a className={LINK} href={href} target="_blank" rel="noopener noreferrer">
      {text}
      <span className="sr-only"> (se abre en una pestaña nueva)</span>
    </a>
  );
  return (
    <CheckField
      checked={checked}
      onChange={onChange}
      error={error}
      inputRef={inputRef}
      label={
        <>
          Acepto las {ext("/legal/condiciones/", "condiciones de contratación")} y el {ext("/legal/aviso-legal/", "aviso legal")}, y he leído la {ext("/legal/privacidad/", "política de privacidad")}.
        </>
      }
    />
  );
}
