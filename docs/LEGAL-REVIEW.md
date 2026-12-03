# Revisión jurídica pendiente

Lista viva de lo que debe revisar o confirmar un profesional antes de usarlo con clientes. Cada punto dice dónde está en el código.

## Servicio profesional «Con asesor» (abierto el 2026-12-03)

Decisión del titular: el servicio profesional del plan «Con asesor» y de los servicios del catálogo lo presta **Praetoria Abogados** (despacho del mismo grupo) por medio de un **abogado colegiado n.º 13.981 del ICAV**. La plataforma y sus herramientas las sigue operando el titular del sitio (`SITE.provider`, aviso legal).

**Regla de privacidad (vinculante):** la persona colegiada no se nombra en ningún archivo, texto, prueba ni commit (ni nombre, ni apellidos, ni DNI/NIF personal, ni número de póliza). Lo comprueba `tests/unit/provider-privacy.test.ts` con huellas SHA-256.

Datos en un solo sitio: `src/content/provider.ts` (colegio, número, título, Estado, normas con enlace, seguro y domicilio profesional). Se muestran en el aviso legal, las condiciones, `/precios/` (bloque «Con asesor»), `/con-asesor/` y la hoja de encargo.

### Bloqueante antes del primer encargo

1. **Hoja de encargo modelo** (`/con-asesor/hoja-de-encargo/`, `src/app/(public)/con-asesor/hoja-de-encargo/page.tsx`, versión `ENGAGEMENT_LETTER_VERSION`): **la debe revisar el letrado antes del primer encargo**. En particular: objeto y exclusiones, honorarios por nivel, baja sin permanencia y efectos, renuncia, secreto profesional, conflicto de intereses, protección de datos (Praetoria Abogados responsable de los datos del encargo), plazos de conservación, quejas ante el ICAV y resolución de conflictos (dictamen o mediación del colegio sobre honorarios). La página lo avisa con un recuadro hasta que se revise.
2. **Quién firma el encargo**: confirmar si la parte es el abogado como profesional individual con la marca «Praetoria Abogados» o una sociedad (en ese caso, razón social, NIF y, si es sociedad profesional, su inscripción en el Registro de Sociedades Profesionales del ICAV). Hoy la web solo dice «Praetoria Abogados» y «abogado colegiado n.º 13.981 del ICAV»; la LSSI (art. 10.1.a) pide además el NIF del prestador del servicio.
3. **Seguro**: la póliza es individual del letrado (XL Insurance Company SE, Sucursal en España, AXA XL; 500.000 € por siniestro y en el agregado anual; vigente hasta el 01/07/2027). Confirmar que cubre el asesoramiento y la presentación de declaraciones tributarias prestados a través de esta plataforma y avisar de la renovación antes del 01/07/2027 (`PROFESSIONAL_PROVIDER.insurance.validUntil`).
4. **Colaboración social con la AEAT**: no está acreditado que el despacho sea colaborador social. La web dice solo «con tu autorización (apoderamiento o colaboración social)» (`AEAT_FILING_NOTE` en `src/content/services.ts`) y **no** afirma que lo sea. Confirmar si el despacho está adherido a un convenio de colaboración social (por ejemplo, a través del ICAV o del Consejo General) o si se trabajará solo con apoderamiento del cliente en el registro de apoderamientos de la AEAT.
5. **Seguridad Social (RETA)**: la web dice que el alta y la baja se hacen «con tu autorización o con tu certificado digital» (`SOCIAL_SECURITY_NOTE`) y no afirma autorización RED. Confirmar el procedimiento real (apoderamiento en la sede de la Seguridad Social, Import@ss con el certificado del cliente o autorización RED si se obtiene).
6. **Comunicación de datos a Praetoria Abogados**: el formulario pide consentimiento para tratar la solicitud y comunicarla a Praetoria Abogados (`ADVISORY_CONSENT_VERSION`, `src/lib/advisory-request.ts`). Revisar el texto de primera capa del formulario y el apartado «Solicitudes del servicio profesional» de la política de privacidad (`/legal/privacidad/#solicitudes`): responsable de la solicitud (titular de la plataforma) frente a responsable del encargo (Praetoria Abogados), base jurídica, plazos y, si procede, un acuerdo entre ambos (corresponsabilidad o comunicación de datos).
7. **Plazos de conservación** de las solicitudes que terminan en encargo y del expediente (prescripción, Ley 10/2010 de prevención del blanqueo cuando aplique). Hoy: solicitudes sin encargo, 12 meses (`advisory_requests_purge`); activas, mientras dure el encargo.
8. **Desistimiento** en el servicio profesional (condiciones, apartado «Servicio profesional»): revisar la redacción sobre el inicio anticipado a petición del consumidor (arts. 103.a y 108 del TRLGDCU).

### No verificado

- El enlace al Código Deontológico (`https://www.abogacia.es/wp-content/uploads/2019/05/Codigo-Deontologico-2019.pdf`) no se pudo abrir desde el entorno de desarrollo (protección anti-robots del sitio del CGAE). El del Estatuto General (BOE-A-2021-4568) sí se comprobó el 2026-12-03.
- El texto literal del servicio de atención al consumidor del ICAV (se cita el art. 12 de la Ley 2/1974, de Colegios Profesionales).

## Datos del titular de la plataforma

Razón social, NIF y domicilio del titular del sitio siguen pendientes en `SITE.provider` (`src/content/site.ts`) y se muestran como «pendiente» en el aviso legal. No se inventan.
