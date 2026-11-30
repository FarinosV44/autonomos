import type { Metadata } from "next";
import { ContactComposer } from "@/components/contact/ContactComposer";
import { PageShell } from "@/components/content/PageShell";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SITE } from "@/content/site";

export const metadata: Metadata = {
  title: "Contacto",
  description: "Habla con nosotros por correo, teléfono o WhatsApp: dudas sobre tus impuestos, planes, servicios profesionales o integraciones con la API.",
  alternates: { canonical: "/contacto/" },
};

const WHATSAPP_TEXT = encodeURIComponent("Hola, os escribo desde asesoriafiscaldigital.es.");

export default function Page() {
  const c = SITE.contact;
  const channels: Array<{ icon: IconName; label: string; value: string; href: string; note: string }> = [
    { icon: "mail", label: "Correo electrónico", value: c.email, href: `mailto:${c.email}`, note: "Respondemos en horario laboral." },
    { icon: "phone", label: "Teléfono", value: c.phone, href: `tel:${c.phoneIntl}`, note: "Centralita en horario de oficina." },
    { icon: "whatsapp", label: "WhatsApp", value: c.whatsapp, href: `https://wa.me/${c.whatsappIntl.replace("+", "")}?text=${WHATSAPP_TEXT}`, note: "Mensajes escritos; te contestamos lo antes posible." },
  ];
  return (
    <PageShell wide title="Contacto" lead="Cuéntanos qué necesitas: una duda sobre tus impuestos, un plan, un servicio profesional o integrar la API." crumbs={[{ href: "/contacto/", label: "Contacto" }]}>
      <div className="grid gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-12">
        <div>
          <ul className="grid list-none gap-4 pl-0">
            {channels.map((ch) => (
              <li key={ch.label} className="tarjeta flex gap-4 p-5">
                <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-lg bg-cuadra-claro text-cuadra">
                  <Icon name={ch.icon} className="size-6" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm text-tinta-2">{ch.label}</p>
                  <a
                    href={ch.href}
                    className="mt-0.5 block break-words text-lg font-semibold text-tinta underline-offset-4 hover:underline"
                    {...(ch.href.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  >
                    {ch.value}
                  </a>
                  <p className="mt-1 text-sm text-tinta-2">{ch.note}</p>
                </div>
              </li>
            ))}
          </ul>
          <section aria-labelledby="antes" className="mt-6 rounded-xl border border-hacienda/40 bg-hacienda-claro p-5">
            <h2 id="antes" className="font-semibold text-hacienda-fuerte">Antes de escribirnos</h2>
            <p className="mt-1 text-tinta-2">
              No envíes por correo ni por WhatsApp tu certificado digital, tu Cl@ve ni contraseñas. Si necesitamos documentos de tu caso, te pediremos que los subas a tu área privada, que es el canal seguro.
            </p>
          </section>
        </div>
        <div className="formulario-tarjeta">
          <h2 className="text-2xl font-[750]">Escríbenos</h2>
          <p className="mt-1 text-tinta-2">Prepara tu mensaje aquí y envíalo desde tu correo o WhatsApp.</p>
          <div className="mt-6">
            <ContactComposer />
          </div>
        </div>
      </div>
    </PageShell>
  );
}
