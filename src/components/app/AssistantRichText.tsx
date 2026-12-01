"use client";

import { Fragment, type ReactNode } from "react";
import { safeSourceUrl } from "@/lib/assistant/shared";

/**
 * Texto del asistente con un formato mínimo y SEGURO: párrafos, listas con guiones o números, **negrita** y enlaces
 * (solo https o rutas del sitio). Nunca se inserta HTML: todo pasa por React como texto.
 */

const INLINE = /\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)|(https:\/\/[^\s)<>«»]+[^\s)<>«».,;:])/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    if (m[1]) out.push(<strong key={i++}>{m[1]}</strong>);
    else {
      const href = safeSourceUrl(m[3] ?? m[4]);
      const label = m[2] ?? m[4];
      out.push(href ? (<a key={i++} href={href} className="text-cuadra underline" {...(href.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer" })}>{label}</a>) : label);
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const LIST_ITEM = /^\s*(?:[-*•]|\d+[.)])\s+/;

export function RichText({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/).filter((b) => b.trim());
  return (
    <>
      {blocks.map((block, bi) => {
        const lines = block.split("\n").filter((l) => l.trim());
        if (lines.length > 0 && lines.every((l) => LIST_ITEM.test(l))) {
          const ordered = /^\s*\d/.test(lines[0]);
          const items = lines.map((l, li) => <li key={li}>{inline(l.replace(LIST_ITEM, ""))}</li>);
          return ordered ? (<ol key={bi} className="mt-2 list-decimal space-y-1 pl-5">{items}</ol>) : (<ul key={bi} className="mt-2 list-disc space-y-1 pl-5">{items}</ul>);
        }
        const heading = /^#{1,4}\s+/.test(lines[0] ?? "");
        return (
          <p key={bi} className={bi === 0 ? (heading ? "font-semibold" : "") : heading ? "mt-3 font-semibold" : "mt-2"}>
            {lines.map((l, li) => (
              <Fragment key={li}>
                {li > 0 && <br />}
                {inline(l.replace(/^#{1,4}\s+/, ""))}
              </Fragment>
            ))}
          </p>
        );
      })}
    </>
  );
}
