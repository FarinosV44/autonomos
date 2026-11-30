import type { Metadata } from "next";
import { PageShell } from "@/components/content/PageShell";
import { SITE } from "@/content/site";

export const metadata: Metadata = {
  title: "Contacto",
  description: "Habla con nosotros por correo, teléfono o WhatsApp: dudas sobre tus impuestos, planes, servicios profesionales o integraciones con la API.",
  alternates: { canonical: "/contacto/" },
};

const WHATSAPP_TEXT = encodeURIComponent("Hola, os escribo desde asesoriafiscaldigital.es.");

export default function Page() {
  const c = SITE.contact;
  const channels = [
    { label: "Correo electrónico", value: c.email, href: `mailto:${c.email}`, note: "Respondemos en horario laboral." },
    { label: "Teléfono", value: c.phone, href: `tel:${c.phoneIntl}`, note: "Centralita en horario de oficina." },
    { label: "WhatsApp", value: c.whatsapp, href: `https://wa.me/${c.whatsappIntl.replace("+", "")}?text=${WHATSAPP_TEXT}`, note: "Mensajes escritos; te contestamos lo antes posible." },
  ];
  return (
    <PageShell title="Contacto" lead="Cuéntanos qué necesitas: una duda sobre tus impuestos, un plan, un servicio profesional o integrar la API." crumbs={[{ href: "/contacto/", label: "Contacto" }]}>
      <ul className="grid list-none gap-4 pl-0">
        {channels.map((ch) => (
          <li key={ch.label} className="rounded-lg border border-linea bg-blanco p-5">
            <p className="text-sm text-tinta-2">{ch.label}</p>
            <a
              href={ch.href}
              className="mt-1 block break-words text-lg font-semibold text-tinta underline-offset-4 hover:underline"
              {...(ch.href.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            >
              {ch.value}
            </a>
            <p className="mt-2 text-sm text-tinta-3">{ch.note}</p>
          </li>
        ))}
      </ul>
      <h2>Antes de escribirnos</h2>
      <p>
        No envíes por correo ni por WhatsApp tu certificado digital, tu Cl@ve ni contraseñas. Si necesitamos documentos de tu caso, te pediremos que los subas a tu área privada, que es el canal seguro.
      </p>
    </PageShell>
  );
}
