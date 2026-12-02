"use client";

import { useCallback, useEffect, useState } from "react";

/** Marcas guardadas: `true` = hecho, `false` = desmarcado a mano (distingue «sin marcar» de «ya estaba hecho por los datos»). */
export type Marks = Record<string, boolean>;

/** Lee las marcas del navegador; solo conserva ids válidos y valores booleanos (el almacenamiento local no es de fiar). */
export function parseMarks(raw: string | null, valid: ReadonlySet<string>): Marks {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter(([k, v]) => valid.has(k) && typeof v === "boolean")) as Marks;
  } catch {
    return {};
  }
}

/**
 * Progreso de una lista marcable guardado solo en el navegador (localStorage, con tolerancia a que no esté disponible).
 * El primer render coincide con el del servidor (sin marcas); las guardadas se cargan al montar.
 */
export function useChecklistProgress(storageKey: string, ids: readonly string[]) {
  const [marks, setMarks] = useState<Marks>({});
  const [ready, setReady] = useState(false);
  const key = ids.join("|");

  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(storageKey);
    } catch {
      /* sin almacenamiento: la lista funciona igual durante la visita */
    }
    setMarks(parseMarks(raw, new Set(key.split("|"))));
    setReady(true);
  }, [storageKey, key]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(marks));
    } catch {
      /* sin persistencia */
    }
  }, [marks, ready, storageKey]);

  const set = useCallback((id: string, value: boolean) => setMarks((prev) => ({ ...prev, [id]: value })), []);
  const reset = useCallback(() => setMarks({}), []);
  return { marks, set, reset, ready };
}
