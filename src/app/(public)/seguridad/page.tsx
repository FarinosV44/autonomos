import type { Metadata } from "next";
import { PageShell } from "@/components/content/PageShell";

export const metadata: Metadata = {
  title: "Seguridad y protección de datos",
  description: "Cómo protegemos tus datos fiscales: cifrado, almacenamiento privado, aislamiento entre clientes, acceso mínimo y control de las integraciones con IA.",
  alternates: { canonical: "/seguridad/" },
};

export default function Page() {
  return (
    <PageShell title="Seguridad y protección de datos" lead="Tus datos fiscales son de los más sensibles que tienes. Así los tratamos." crumbs={[{ href: "/seguridad/", label: "Seguridad" }]}>
      <p className="rounded-md border border-linea bg-blanco p-3 text-tinta-2">
        El área privada está en desarrollo. Estas son las garantías con las que la estamos construyendo; las verificaremos con pruebas antes de abrirla al público.
      </p>
      <h2>Las calculadoras no envían tus datos</h2>
      <p>Las calculadoras públicas se ejecutan en tu navegador. Los importes que introduces no salen de tu dispositivo salvo que decidas guardar la simulación en tu cuenta.</p>
      <h2>Aislamiento entre clientes</h2>
      <p>Cada registro de la base de datos está protegido por políticas de seguridad a nivel de fila: un cliente solo puede leer sus propios datos, y un profesional solo los expedientes que tiene asignados.</p>
      <h2>Documentos</h2>
      <p>Las facturas y documentos se guardan en almacenamiento privado y cifrado. Solo se accede a ellos mediante enlaces temporales de corta duración.</p>
      <h2>Accesos</h2>
      <p>El equipo y los profesionales acceden con doble factor de autenticación. Cada acceso a datos de clientes queda registrado.</p>
      <h2>Inteligencia artificial</h2>
      <p>
        Usamos IA para leer facturas y responder dudas. No usamos tus documentos para entrenar modelos. Los asistentes externos que conectes (Claude, ChatGPT…) solo acceden a lo que autorices, con permisos concretos que puedes revocar.
      </p>
      <h2>Lo que nunca guardamos</h2>
      <p>No pedimos ni guardamos tu certificado digital, tu Cl@ve ni contraseñas de la Agencia Tributaria.</p>
      <h2>Tus derechos</h2>
      <p>Puedes descargar tus datos o pedir que los borremos desde tu cuenta, salvo lo que la ley nos obligue a conservar.</p>
    </PageShell>
  );
}
