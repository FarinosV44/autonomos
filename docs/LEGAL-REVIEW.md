# Revisión jurídica pendiente

Lista viva de lo que debe revisar o confirmar un profesional antes de usarlo con clientes. Cada punto dice dónde está en el código.

## Servicio profesional «Con asesor» (abierto el 2026-12-03)

Decisión del titular: el servicio profesional del plan «Con asesor» y de los servicios del catálogo lo presta **Praetoria Abogados** (despacho del mismo grupo) por medio de un **abogado colegiado n.º 13.981 del ICAV**. La plataforma y sus herramientas las sigue operando el titular del sitio (`SITE.provider`, aviso legal).

**Regla de privacidad (vinculante):** la persona colegiada no se nombra en ningún archivo, texto, prueba ni commit (ni nombre, ni apellidos, ni DNI/NIF personal, ni número de póliza). Lo comprueba `tests/unit/provider-privacy.test.ts` con huellas SHA-256.

Datos en un solo sitio: `src/content/provider.ts` (sociedad prestadora PRAETORIA SL, NIF B21810452; colegio, número, título, Estado, normas con enlace, seguro y domicilio profesional). Se muestran en el aviso legal (LSSI art. 10.1, letras a, d y e), las condiciones, `/precios/` (bloque «Con asesor»), `/con-asesor/` y la hoja de encargo.

### Bloqueante antes del primer encargo

1. **Hoja de encargo modelo** (`/con-asesor/hoja-de-encargo/`, `src/app/(public)/con-asesor/hoja-de-encargo/page.tsx`, versión `ENGAGEMENT_LETTER_VERSION`): **la debe revisar el letrado antes del primer encargo**. En particular: objeto y exclusiones, honorarios por nivel, baja sin permanencia y efectos, renuncia, secreto profesional, conflicto de intereses, protección de datos (Praetoria Abogados responsable de los datos del encargo), plazos de conservación, quejas ante el ICAV y resolución de conflictos (dictamen o mediación del colegio sobre honorarios). La página lo avisa con un recuadro hasta que se revise.
2. **Quién firma el encargo**: la web identifica como prestadora a la sociedad **PRAETORIA SL, NIF B21810452** (marca «Praetoria Abogados») y al profesional como «abogado colegiado n.º 13.981 del ICAV». Confirmar que la parte del encargo es la sociedad y, si es sociedad profesional, su inscripción en el Registro de Sociedades Profesionales del ICAV (dato que habría que añadir).
3. **Seguro**: la póliza es **individual del letrado** (XL Insurance Company SE, Sucursal en España, AXA XL; 500.000 € por siniestro y en el agregado anual; vigente hasta el 01/07/2027). Contacto de la aseguradora: su web oficial (https://axaxl.com/es), sin teléfonos. **No consta el ámbito territorial**: la web dice «según póliza; a disposición del cliente» (`PROFESSIONAL_PROVIDER.insurance.territory`); sustituirlo por el ámbito de la póliza (p. ej. «España»). Confirmar también que una póliza individual cubre los encargos que firma la sociedad y la presentación de declaraciones, y avisar de la renovación antes del 01/07/2027.
4. **Habilitación ante la AEAT**: la web solo dice «con tu autorización (apoderamiento ante la AEAT)» (`AEAT_FILING_NOTE`). No se menciona ninguna otra habilitación en los textos públicos (lo comprueba `tests/unit/advisory-request.test.ts`). Si el despacho llega a adherirse a un convenio, se podrá añadir con su acreditación.
5. **Seguridad Social (RETA)**: la web dice que el alta y la baja se hacen «con tu autorización» (`SOCIAL_SECURITY_NOTE`), sin afirmar autorización RED. Confirmar el procedimiento real (apoderamiento en la sede de la Seguridad Social o autorización RED si se obtiene).
6. **Privacidad de las solicitudes**: responsable, **PRAETORIA SL (Praetoria Abogados), NIF B21810452**; recibe todos los datos del formulario solo para estudiar la solicitud, contactar, preparar la hoja de encargo y prestar el servicio; sin cesión a otras empresas. Revisar la primera capa del formulario (la misma en /con-asesor/ y en el formulario rápido de la portada, src/components/advisory/AdvisoryPrivacy.tsx), el consentimiento (`ADVISORY_CONSENT_VERSION`) y `/legal/privacidad/#solicitudes`, y si el titular de la plataforma actúa como encargado del tratamiento (requeriría contrato del art. 28 RGPD).
7. **Plazos de conservación**: descartadas y cerradas, 12 meses desde el cierre (`closed_at`); abiertas sin encargo, 12 meses sin movimiento (`advisory_requests_purge`); activas, pasan al expediente del encargo: mientras dure y, después, los plazos legales de prescripción (y los de la Ley 10/2010 cuando aplique). Confirmar el plazo concreto del expediente.
8. **Desistimiento** en el servicio profesional (condiciones, apartado «Servicio profesional»): revisar la redacción sobre el inicio anticipado a petición del consumidor (arts. 103.a y 108 del TRLGDCU).

### No verificado

- El enlace al Código Deontológico (`https://www.abogacia.es/wp-content/uploads/2019/05/Codigo-Deontologico-2019.pdf`) no se pudo abrir desde el entorno de desarrollo (protección anti-robots del sitio del CGAE). El del Estatuto General (BOE-A-2021-4568) sí se comprobó el 2026-12-03.
- El texto literal del servicio de atención al consumidor del ICAV (se cita el art. 12 de la Ley 2/1974, de Colegios Profesionales).

## Datos del titular de la plataforma

Razón social, NIF y domicilio del titular del sitio siguen pendientes en `SITE.provider` (`src/content/site.ts`) y se muestran como «pendiente» en el aviso legal. No se inventan.

## Primera consulta gratuita de 15 minutos (2026-12-06)

Decisión del titular: se ofrece una primera consulta gratuita de 15 minutos (teléfono o videollamada) para valorar el caso antes de cualquier encargo. Texto en `src/content/provider.ts` (`freeConsultation`), `/con-asesor/`, el bloque «¿Prefieres que lo revise un asesor?» y la hoja de encargo (apartado 3, versión 2026-12-06). **Pendiente de revisión del letrado**: que Praetoria Abogados asume ese tiempo, que la consulta no crea encargo ni relación profesional, el deber de secreto y conflicto de intereses desde ese primer contacto, y si conviene un aviso de que no es asesoramiento vinculante.

## Política de cookies: modo avanzado de Google y eventos de conversión (2026-12-06)

El texto anterior afirmaba que no se hacía ninguna petición a Google antes de elegir o al rechazar; con el modo avanzado de Consent Mode (decisión del 2026-12-01) GTM se carga siempre con todo denegado y puede enviar pings sin cookies. Texto nuevo en `/legal/cookies/` (apartado «Cookies de analítica»), con las acciones medidas. **Revisar**: base jurídica de los pings sin cookies (LSSI art. 22.2 y criterio de la AEPD sobre el modo avanzado) y, si no se acepta, volver al modo básico o exigir `analytics_storage` en las etiquetas de GTM.
