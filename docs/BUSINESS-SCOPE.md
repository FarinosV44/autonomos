# Delimitación del negocio — Asesoría Fiscal Digital y European Commerce Compliance

Decisión del titular (2026-11-30). Vinculante para producto, contenidos, SEO, roadmap, agentes e issues.

## Dos proyectos, dos segmentos complementarios

| | **Asesoría Fiscal Digital** (este repositorio) | **European Commerce Compliance** |
|---|---|---|
| Dominio | `asesoriafiscaldigital.es` (definitivo) | `asesoriafiscalecommerce.es` |
| Repositorio | `FarinosV44/autonomos` | `FarinosV44/asesoriafiscalecommerce.es` |
| Público | Autónomos, profesionales independientes y microempresas en España | Comercio electrónico internacional y empresas extranjeras que venden en España |
| Especialidad | Gestión fiscal automatizada, calculadoras gratuitas, IRPF, IVA nacional, cuota de autónomos, trimestrales, renta, digitalización de facturas, contabilidad, gastos deducibles, optimización fiscal, altas y bajas de autónomos, suscripciones económicas, asistente fiscal con IA, servidor MCP, API fiscal | Amazon FBA, representación fiscal, registro de IVA internacional, OSS e IOSS, EPR, GPSR, cumplimiento normativo de productos, obligaciones de empresas extranjeras que venden en España |

**Objetivo:** dominar dos segmentos complementarios del mercado fiscal sin competir entre nosotros.

## Reglas

1. **No canibalizar.** Asesoría Fiscal Digital no crea páginas comerciales, calculadoras, artículos ni landings cuyo tema principal sea Amazon, marketplaces, venta online internacional, OSS/IOSS, representación fiscal, registro de IVA en otros países, EPR o GPSR. Esas búsquedas son de European Commerce Compliance.
2. **Temas frontera.** Un autónomo español que vende online *solo en España* es nuestro (IVA nacional, IRPF, cuota). En cuanto aparecen ventas a otros países de la UE por encima del umbral, OSS/IOSS, Amazon FBA en otros países o productos sujetos a EPR/GPSR, el caso se deriva.
3. **Venta cruzada solo con necesidad real.** Ver abajo. Nada de banners genéricos ni enlaces en el pie de cada página.
4. **Marcas diferenciadas.** Identidad visual, tono, dominio y captación propios. No se presentan como la misma empresa comercial; se puede decir que pertenecen al mismo grupo.
5. **Datos aislados.** Proyectos de Supabase, buckets, claves de Stripe y listas de correo separados. Ningún dato personal pasa de una plataforma a otra sin el consentimiento expreso del cliente.
6. **Reutilización técnica sí, contenidos comerciales no.** Se pueden compartir componentes (reglas fiscales, calendario, seguridad, PDF, correo, Stripe) copiándolos con su procedencia en `docs/REUSE-AND-LICENSE-AUDIT.md`; no se copian textos, páginas comerciales ni la estrategia de captación.

## Venta cruzada (sistema)

Datos en `src/content/site.ts` (`SITE.sister`) y componente `src/components/content/SisterReferral.tsx`.

**De Asesoría Fiscal Digital hacia European Commerce Compliance**, solo en estos puntos:

- Página de servicios: en lugar de un servicio propio de comercio electrónico, una derivación explicada.
- Área privada: si el cliente marca en su perfil que opera con empresas de otros países de la UE (`intra_eu`), un aviso discreto en el panel.
- Contenidos sobre IVA o gastos donde el lector pregunte por ventas fuera de España (enlace contextual, no a pie de página).
- Formularios de servicio o contacto: si el caso es de comercio electrónico internacional, se ofrece la derivación.

**De European Commerce Compliance hacia nosotros** (a implementar en su repositorio, con autorización): vendedores residentes en España que necesitan llevar su IRPF, cuota de autónomos, IVA nacional o renta.

**Cómo se deriva:**

- Enlace a la home o a la página del servicio concreto, con `utm_source=asesoriafiscaldigital&utm_medium=referral&utm_campaign=cross-sell`. Sin datos personales en la URL.
- Si en el futuro se transfiere un expediente, será con consentimiento expreso registrado y un formulario en la plataforma de destino; nunca compartiendo bases de datos.
- Medición: solo el clic agregado (sin cookies de terceros).

## Qué cambia en el roadmap

- **Eliminado:** el servicio «Fiscalidad de comercio electrónico» (`src/content/services.ts`); las páginas por profesión de «Vendedores de Amazon» y «Comercios electrónicos» con enfoque internacional; el artículo «Qué impuestos paga un vendedor de Amazon». Todo eso se deriva.
- **Se mantiene:** IVA nacional, autónomos que venden online solo en España (como un sector más, sin enfoque marketplace), operaciones intracomunitarias básicas de servicios para profesionales (modelo 349) como obligación informativa, con derivación si la operativa es de venta de bienes a consumidores de otros países.

## Análisis de European Commerce Compliance (2026-11-30, solo lectura)

- **Stack:** Next.js 16, React 19, Tailwind 4 y Zod 4, en Hostinger Node, igual que nosotros. Leads en disco, sin Supabase ni Stripe. Mismo titular (PRAETORIA SL). Copiar componentes entre ambos es lícito; se anota en `docs/REUSE-AND-LICENSE-AUDIT.md`.
- **Lo que ECC ya cubre y no debemos duplicar:**
  - servicios de IVA internacional, OSS/IOSS (369), Intrastat/ROI/349, representación fiscal, EPR, GPSR, recuperación de IVA extranjero (360) y abogados ecommerce;
  - Amazon (FBA, paneuropeo, suspensión, fondos retenidos), Shopify, TikTok Shop, Etsy, eBay, WooCommerce y Miravia;
  - páginas por país, calculadoras de IVA UE y de margen de marketplace, y `calendario-fiscal-ecommerce`.
- **Solapes a resolver con ECC** (requieren tocar su repositorio, con autorización):
  1. `asesoria-fiscal-ecommerce` ofrece «autónomo que vende online (contabilidad, IVA, IRPF y OSS) desde 49 €/mes». Propuesta: ECC mantiene el ángulo «vendedor con operaciones internacionales/OSS» y la intención «asesoría fiscal autónomos» es nuestra.
  2. `calendario-fiscal-ecommerce` incluye modelos nacionales. La búsqueda «calendario fiscal autónomos» es nuestra. Además, hay riesgo de que los plazos de ambos calendarios diverjan: ECC debería tomar los plazos domésticos de nuestro `packages/tax-engine` y quedarse solo con OSS, IOSS, 349 e Intrastat.
  3. Los textos legales y de «quiénes somos» no deben repetirse literalmente entre dominios.
- **Derivaciones naturales:**
  - **ECC → nosotros:** vendedores con menos de 10.000 € de ventas a otros países de la UE (tramo `lt10k` de su formulario). Su IVA tributa en España y su IRPF y su cuota son domésticos. También autónomos de Etsy, eBay o WooCommerce que se dan de alta. ECC tiene `components/forms/lead-source.ts` para atribuir el origen.
  - **Nosotros → ECC:** ventas a la UE por encima de 10.000 €, OSS/IOSS, stock en almacenes FBA de otro país, EPR, GPSR, LUCID, suspensión de cuentas de marketplace o representación fiscal.
- **Patrones a adoptar de ECC:**
  - catálogo único que alimenta sitemap, `llms.txt`, Markdown por ruta y MCP (`src/lib/agent/*`);
  - estado de revisión por página con cierre de indexación si falta revisión;
  - banner de consentimiento con GA4 condicionado;
  - Content-Signal en robots.
