"use client";

import { useId, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

/**
 * Piezas de formulario con el mismo comportamiento en todo el sitio:
 * etiqueta visible, ayuda, error en línea enlazado con aria-describedby y aria-invalid,
 * foco visible y estados de carga y éxito. Sin librerías.
 */

export interface TextFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  error?: string | null;
  hint?: ReactNode;
  type?: "text" | "email" | "password" | "tel";
  autoComplete?: string;
  inputMode?: "text" | "email" | "numeric" | "tel";
  required?: boolean;
  /** Muestra «(opcional)» junto a la etiqueta. */
  optional?: boolean;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  name?: string;
  inputRef?: (el: HTMLInputElement | HTMLTextAreaElement | null) => void;
  /** Contenido bajo el campo que no es ayuda ni error (p. ej. la lista de requisitos de la contraseña). */
  extra?: ReactNode;
}

export function TextField({ label, value, onChange, onBlur, error, hint, type = "text", autoComplete, inputMode, required = true, optional, multiline, rows = 5, maxLength, name, inputRef, extra }: TextFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const [reveal, setReveal] = useState(false);
  const isPassword = type === "password";
  const describedBy = [hint ? hintId : null, error ? errId : null].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    name,
    value,
    required,
    maxLength,
    autoComplete,
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": describedBy,
    onBlur,
    className: "campo",
  };

  return (
    <div>
      <label htmlFor={id} className="campo-etiqueta">
        {label}
        {optional && <span className="campo-opcional">(opcional)</span>}
      </label>
      {multiline ? (
        <textarea {...common} ref={inputRef as (el: HTMLTextAreaElement | null) => void} rows={rows} className="campo resize-y py-3" onChange={(e) => onChange(e.target.value)} />
      ) : (
        <div className="relative">
          <input
            {...common}
            ref={inputRef as (el: HTMLInputElement | null) => void}
            type={isPassword && reveal ? "text" : type}
            inputMode={inputMode}
            className={`campo ${isPassword ? "pr-14" : ""}`}
            onChange={(e) => onChange(e.target.value)}
            spellCheck={type === "email" || isPassword ? false : undefined}
            autoCapitalize={type === "email" ? "none" : undefined}
          />
          {isPassword && (
            <button
              type="button"
              className="absolute inset-y-0 right-1 my-auto grid size-11 place-items-center rounded-md text-tinta-2 hover:bg-linea-suave hover:text-tinta"
              aria-pressed={reveal}
              aria-label={reveal ? "Ocultar contraseña" : "Mostrar contraseña"}
              onClick={() => setReveal((v) => !v)}
            >
              <Icon name={reveal ? "eyeOff" : "eye"} className="size-5" />
            </button>
          )}
        </div>
      )}
      {hint && (
        <p id={hintId} className="campo-ayuda">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="campo-error">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      {extra}
    </div>
  );
}

export function CheckField({ label, checked, onChange, error, onBlur, inputRef }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; error?: string | null; onBlur?: () => void; inputRef?: (el: HTMLInputElement | null) => void }) {
  const id = useId();
  const errId = `${id}-err`;
  return (
    <div>
      <label htmlFor={id} className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-md text-[0.95rem]">
        <input
          id={id}
          ref={inputRef}
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 accent-[var(--color-cuadra)]"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          onBlur={onBlur}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={errId} className="campo-error">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

export function SelectField({ label, value, onChange, onBlur, options, error, hint, placeholder = "Elige una opción", required = true }: { label: string; value: string; onChange: (v: string) => void; onBlur?: () => void; options: Array<{ value: string; label: string }>; error?: string | null; hint?: ReactNode; placeholder?: string; required?: boolean }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = [hint ? hintId : null, error ? errId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="campo-etiqueta">
        {label}
      </label>
      <select id={id} className="campo" value={value} required={required} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} aria-invalid={error ? true : undefined} aria-describedby={describedBy}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <p id={hintId} className="campo-ayuda">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="campo-error">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

/** Aviso de error de todo el formulario (p. ej. credenciales incorrectas). */
export function FormAlert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-aviso/30 bg-aviso-claro p-3.5 text-aviso">
      <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
      <p className="font-medium">{children}</p>
    </div>
  );
}

/** Estado de éxito: sustituye al formulario cuando se ha enviado. */
export function FormSuccess({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" className="rounded-xl border border-cuadra/30 bg-cuadra-claro p-6 text-center sm:p-8">
      <span aria-hidden className="mx-auto grid size-12 place-items-center rounded-full bg-cuadra text-white">
        <Icon name="check" className="size-6" />
      </span>
      <p className="mt-4 text-xl font-[750]">{title}</p>
      <div className="mt-2 text-tinta-2">{children}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function SubmitButton({ loading, children, loadingLabel = "Un momento…" }: { loading: boolean; children: ReactNode; loadingLabel?: string }) {
  return (
    // onMouseDown: el botón no roba el foco al campo, para que el error de «blur» no desplace el botón justo antes del clic.
    <button type="submit" className="btn btn-primario btn-lg w-full" disabled={loading} aria-busy={loading} onMouseDown={(e) => e.preventDefault()}>
      {loading && (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-5 motion-safe:animate-spin">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.3" />
          <path d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      {loading ? loadingLabel : children}
    </button>
  );
}
