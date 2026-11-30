"use client";

import { useRef, useState } from "react";
import { FormAlert, FormSuccess, SelectField, TextField } from "@/components/ui/Form";
import { Icon } from "@/components/ui/Icon";
import { SITE } from "@/content/site";
import { composeContactMessage, validateContact, type ContactDraft } from "@/lib/form-validation";

const CONTACT_TOPICS = [
  { value: "impuestos", label: "Dudas sobre mis impuestos" },
  { value: "planes", label: "Planes y precios" },
  { value: "servicios", label: "Servicios profesionales" },
  { value: "api", label: "API o integración con mi IA (MCP)" },
  { value: "otro", label: "Otra consulta" },
];

type Channel = "email" | "whatsapp";
type Errors = Partial<Record<keyof ContactDraft, string | null>>;

/**
 * Prepara un mensaje para tu correo o para WhatsApp. No hay envío por nuestros servidores:
 * lo que escribes solo sale de tu dispositivo cuando tú lo envías desde tu aplicación.
 */
export function ContactComposer() {
  const [draft, setDraft] = useState<ContactDraft>({ name: "", email: "", topic: "", message: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [done, setDone] = useState<Channel | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const refs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({});
  // Un error ya mostrado se corrige en cuanto el valor es válido (sin esperar a salir del campo).
  const set = (k: keyof ContactDraft) => (v: string) => {
    const next = { ...draft, [k]: v };
    setDraft(next);
    if (errors[k]) setErrors((e) => ({ ...e, [k]: validateContact(next)[k] ?? null }));
  };
  // Evita que el botón le robe el foco al campo: así no se muestra ni se oculta un error de «blur» justo antes del clic y el botón no se mueve.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  const blur = (k: keyof ContactDraft) => () => setErrors((e) => ({ ...e, [k]: validateContact(draft)[k] ?? null }));

  function send(channel: Channel) {
    const found = validateContact(draft);
    setErrors(found);
    const first = (["name", "email", "topic", "message"] as const).find((k) => found[k]);
    if (first) return refs.current[first]?.focus();
    const topicLabel = CONTACT_TOPICS.find((t) => t.value === draft.topic)?.label ?? "Consulta";
    const { subject, body } = composeContactMessage(draft, topicLabel);
    if (channel === "email") {
      window.location.href = `mailto:${SITE.contact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    } else {
      // Sin «noopener» en las características, porque entonces open() devuelve siempre null y no se sabría si el navegador lo bloqueó.
      const w = window.open(`https://wa.me/${SITE.contact.whatsappIntl.replace("+", "")}?text=${encodeURIComponent(`${subject}\n\n${body}`)}`, "_blank");
      if (w) w.opener = null;
      setPopupBlocked(!w);
    }
    setDone(channel);
  }

  if (done) {
    return (
      <FormSuccess
        title="Mensaje preparado"
        action={
          <button type="button" className="btn btn-secundario" onClick={() => setDone(null)}>
            Editar el mensaje
          </button>
        }
      >
        <p>
          {done === "email" ? "Se ha abierto tu aplicación de correo con el mensaje listo para enviar." : "Se ha abierto WhatsApp con el mensaje listo para enviar."} Hasta que lo envíes tú, no ha salido de tu dispositivo.
        </p>
        {done === "email" && (
          <p className="mt-2 text-sm">
            ¿No se abrió nada? Escríbenos a <a className="font-semibold text-cuadra underline" href={`mailto:${SITE.contact.email}`}>{SITE.contact.email}</a>.
          </p>
        )}
        {popupBlocked && <p className="mt-2 text-sm">Tu navegador ha bloqueado la ventana de WhatsApp. Permítela o escribe al {SITE.contact.whatsapp}.</p>}
      </FormSuccess>
    );
  }

  const reg = (k: string) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
    refs.current[k] = el;
  };

  return (
    <form noValidate onSubmit={(e) => e.preventDefault()} aria-label="Preparar un mensaje" className="space-y-5">
      <fieldset className="space-y-5">
        <legend className="mb-1 text-sm font-bold uppercase tracking-[0.12em] text-tinta-2">Tus datos</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Nombre" autoComplete="name" value={draft.name} onChange={set("name")} onBlur={blur("name")} error={errors.name} inputRef={reg("name")} />
          <TextField label="Correo electrónico" type="email" autoComplete="email" inputMode="email" value={draft.email} onChange={set("email")} onBlur={blur("email")} error={errors.email} inputRef={reg("email")} hint="Para que podamos responderte." />
        </div>
      </fieldset>
      <fieldset className="space-y-5">
        <legend className="mb-1 text-sm font-bold uppercase tracking-[0.12em] text-tinta-2">Tu consulta</legend>
        <SelectField label="Tema" value={draft.topic} onChange={set("topic")} onBlur={blur("topic")} options={CONTACT_TOPICS} error={errors.topic} />
        <TextField
          label="Mensaje"
          multiline
          rows={6}
          maxLength={1500}
          value={draft.message}
          onChange={set("message")}
          onBlur={blur("message")}
          error={errors.message}
          inputRef={reg("message")}
          hint={
            <>
              No incluyas tu certificado digital, tu Cl@ve ni contraseñas. <span className="cifra">{draft.message.length}/1500</span>
            </>
          }
        />
      </fieldset>
      {Object.values(errors).some(Boolean) && <FormAlert>Revisa los campos marcados antes de continuar.</FormAlert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" className="btn btn-primario btn-lg" onMouseDown={keepFocus} onClick={() => send("email")}>
          <Icon name="mail" className="size-5" />
          Abrir en mi correo
        </button>
        <button type="button" className="btn btn-secundario btn-lg" onMouseDown={keepFocus} onClick={() => send("whatsapp")}>
          <Icon name="whatsapp" className="size-5" />
          Enviar por WhatsApp
        </button>
      </div>
      <p className="text-sm text-tinta-2">Se abrirá tu aplicación con el mensaje preparado. No guardamos nada en nuestros servidores hasta que lo envíes.</p>
    </form>
  );
}
