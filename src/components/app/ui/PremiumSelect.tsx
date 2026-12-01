"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AppIcon } from "./icons";

export interface PremiumOption {
  value: string;
  label: string;
  /** Línea secundaria bajo la etiqueta (opcional). */
  description?: string;
}

/** A partir de este número de opciones el menú ofrece su propio buscador. */
const SEARCH_THRESHOLD = 7;
const GAP = 6;
const MAX_LIST = 280;

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Selector premium: un combobox «solo selección» (WAI-ARIA) con una lista flotante.
 * Teclado: ↑ ↓ Inicio Fin mueven, Intro o Espacio eligen, Esc cierra y devuelve el foco, Tab y clic fuera cierran,
 * escribir una letra salta a la opción que empieza así. Con listas largas aparece un buscador. El menú va en un portal
 * con `position: fixed`, así ningún contenedor con `overflow` lo recorta, y se abre hacia arriba si abajo no cabe.
 * El valor viaja en un `<input type="hidden">`: sirve igual dentro de un formulario GET o de una Server Action que un
 * `<select>` nativo. Sin scripts en línea.
 */
export function PremiumSelect({
  name,
  label,
  options,
  value: controlled,
  defaultValue = "",
  onChange,
  id,
  hint,
  error,
  placeholder = "Elige una opción",
  searchPlaceholder = "Buscar…",
  noResultsLabel = "Sin resultados",
  hideLabel = false,
  disabled = false,
  submitOnChange = false,
  className = "",
  compact = false,
  testId,
}: {
  name?: string;
  label: string;
  options: readonly PremiumOption[];
  /** Valor controlado; si se omite, el componente lleva su propio estado desde `defaultValue`. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  id?: string;
  hint?: ReactNode;
  error?: string | null;
  /** Texto cuando el valor no coincide con ninguna opción (p. ej. aún sin elegir). */
  placeholder?: string;
  searchPlaceholder?: string;
  noResultsLabel?: string;
  hideLabel?: boolean;
  disabled?: boolean;
  /** Envía el formulario que lo contiene al elegir (filtros que se aplican solos). */
  submitOnChange?: boolean;
  className?: string;
  compact?: boolean;
  testId?: string;
}) {
  const uid = useId();
  const triggerId = id ?? `${uid}-btn`;
  const listId = `${uid}-list`;
  const labelId = `${uid}-label`;
  const hintId = `${uid}-hint`;
  const errId = `${uid}-err`;
  const [inner, setInner] = useState(defaultValue);
  const value = controlled ?? inner;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean; maxList: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const submitNext = useRef(false);
  const searchable = options.length > SEARCH_THRESHOLD;

  const shown = useMemo(() => {
    const q = fold(query.trim());
    return q ? options.filter((o) => fold(o.label).includes(q)) : options;
  }, [options, query]);
  const selected = options.find((o) => o.value === value);

  const place = () => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const searchH = searchable ? 50 : 0;
    const natural = Math.min(MAX_LIST, shown.length * 42 + 14) + searchH;
    const below = window.innerHeight - r.bottom - GAP - 8;
    const above = r.top - GAP - 8;
    const up = below < natural && above > below;
    const room = up ? above : below;
    const width = Math.min(Math.max(r.width, 224), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    setPos({ top: up ? r.top - GAP : r.bottom + GAP, left, width, up, maxList: Math.max(120, Math.min(MAX_LIST, room - searchH)) });
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
    // `place` se recrea en cada render: incluirla volvería a enlazar los oyentes cada vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, shown.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !trigger.current?.contains(t)) close(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const placed = !!pos;
  useEffect(() => {
    if (open && placed && searchable) search.current?.focus({ preventScroll: true });
  }, [open, placed, searchable]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`${uid}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, uid]);

  // El envío espera a que el input oculto lleve ya el valor nuevo.
  useEffect(() => {
    if (submitNext.current) {
      submitNext.current = false;
      trigger.current?.form?.requestSubmit();
    }
  }, [value]);

  function openMenu() {
    if (disabled) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }
  function close(refocus: boolean) {
    setOpen(false);
    setPos(null);
    setQuery("");
    if (refocus) trigger.current?.focus();
  }
  function pick(o: PremiumOption | undefined) {
    if (!o) return;
    if (o.value !== value) {
      if (controlled === undefined) setInner(o.value);
      onChange?.(o.value);
      if (submitOnChange) submitNext.current = true;
    }
    close(true);
  }
  function typeAhead(key: string) {
    const now = Date.now();
    typed.current = { text: (now - typed.current.at > 700 ? "" : typed.current.text) + fold(key), at: now };
    const i = shown.findIndex((o) => fold(o.label).startsWith(typed.current.text));
    if (i >= 0) {
      if (open) setActive(i);
      else pick(shown[i]);
    }
  }
  function onKey(e: KeyboardEvent) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openMenu();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeAhead(e.key);
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => Math.min(shown.length - 1, i + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(Math.max(0, shown.length - 1));
        break;
      case "Enter":
        e.preventDefault();
        pick(shown[active]);
        break;
      case " ":
        if (!searchable) {
          e.preventDefault();
          pick(shown[active]);
        }
        break;
      case "Escape":
        e.preventDefault();
        close(true);
        break;
      case "Tab":
        close(false);
        break;
      default:
        if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeAhead(e.key);
    }
  }

  const activeId = open && shown[active] ? `${uid}-opt-${active}` : undefined;
  const describedBy = [hint ? hintId : null, error ? errId : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className={`min-w-0 ${className}`}>
      <span id={labelId} className={hideLabel ? "sr-only" : "campo-etiqueta"} onClick={() => trigger.current?.focus()}>
        {label}
      </span>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-labelledby={`${labelId} ${triggerId}`}
        aria-activedescendant={searchable ? undefined : activeId}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        disabled={disabled}
        data-testid={testId}
        data-value={value}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onKey}
        className={`app-field flex w-full min-w-0 items-center justify-between gap-2 px-3.5 text-left ${compact ? "min-h-12 text-[0.95rem]" : "min-h-12"} ${open ? "app-field-open" : ""}`}
      >
        <span className={`truncate ${selected ? "" : "text-tinta-3"}`}>{selected?.label ?? placeholder}</span>
        <AppIcon name="chevronDown" className={`size-4 text-tinta-3 transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      {hint && (
        <p id={hintId} className="campo-ayuda">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="campo-error">
          <AppIcon name="alert" className="mt-0.5 size-4" />
          <span>{error}</span>
        </p>
      )}
      {open &&
        pos &&
        createPortal(
          <div
            ref={menu}
            data-testid={testId ? `${testId}-menu` : undefined}
            className={`app-menu fixed z-[60] ${pos.up ? "app-menu-up" : ""}`}
            style={{ left: pos.left, width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}
          >
            {searchable && (
              <div className="flex items-center gap-2 border-b border-linea-suave px-3.5">
                <AppIcon name="search" className="size-4 text-tinta-3" />
                <input
                  ref={search}
                  type="text"
                  role="searchbox"
                  aria-controls={listId}
                  aria-activedescendant={activeId}
                  aria-label={searchPlaceholder}
                  placeholder={searchPlaceholder}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onKey}
                  className="min-h-12 w-full min-w-0 bg-transparent text-[0.95rem] outline-none placeholder:text-tinta-3"
                />
              </div>
            )}
            <ul id={listId} role="listbox" aria-labelledby={labelId} style={{ maxHeight: pos.maxList }} className="overflow-y-auto p-1.5">
              {shown.length === 0 && <li className="px-3 py-2.5 text-sm text-tinta-3">{noResultsLabel}</li>}
              {shown.map((o, i) => {
                const isSel = o.value === value;
                return (
                  <li
                    key={o.value || "__vacio"}
                    id={`${uid}-opt-${i}`}
                    role="option"
                    aria-selected={isSel}
                    onPointerMove={() => setActive(i)}
                    onClick={() => pick(o)}
                    className={`flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-[0.95rem] ${i === active ? "bg-cuadra-claro/70" : ""} ${isSel ? "font-semibold" : ""}`}
                  >
                    <span className="min-w-0">
                      <span className="block break-words">{o.label}</span>
                      {o.description && <span className="block text-sm font-normal text-tinta-3">{o.description}</span>}
                    </span>
                    {isSel && <AppIcon name="check" className="size-4 text-cuadra" strokeWidth={2.2} />}
                  </li>
                );
              })}
            </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}
