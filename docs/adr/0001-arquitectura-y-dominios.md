# ADR 0001 — Arquitectura, dominios y aislamiento respecto a European Commerce Compliance

- **Estado:** aceptada (2026-11-30)
- **Contexto:** SaaS de asesoría fiscal para autónomos y microempresas españolas. Alojamiento en Hostinger (Node.js), un solo proceso. El grupo tiene otro proyecto, European Commerce Compliance (ECC), dedicado al comercio electrónico internacional.

## Decisión

> **Enmienda 2026-12-06:** los subdominios `api.` y `mcp.` no existen en DNS (NXDOMAIN). Decisión del titular: anunciar la API y el MCP en el dominio raíz, `https://asesoriafiscaldigital.es/api/v1` y `https://asesoriafiscaldigital.es/api/mcp` (valores por defecto de `SITE.apiUrl` y `SITE.mcpUrl`). El enrutado por host de `src/proxy.ts` se conserva por si algún día se crean, pero hoy no se anuncia.

1. **Una sola aplicación Next.js (app router)** sirve tres hosts y enruta por cabecera `Host` en `src/proxy.ts`:
   - `asesoriafiscaldigital.es`: web pública y área privada (`/app/`).
   - `api.asesoriafiscaldigital.es/v1/...`, reescrito a `/api/v1/...`: API REST con OpenAPI.
   - `mcp.asesoriafiscaldigital.es/mcp`, reescrito a `/api/mcp`: servidor MCP sin estado.

   Las redirecciones se construyen desde `SITE.url`, nunca desde la cabecera `Host`.
2. **Un único motor fiscal** (`packages/tax-engine`): determinista y versionado (`ENGINE_VERSION`, `CALENDAR_VERSION`). Lo consumen la web, la API, el MCP y el área privada a través del registro `CALCULATORS`. No hay cálculos fiscales fuera del motor.
3. **Datos en Supabase** (Postgres, Auth y Storage):
   - El aislamiento se hace con RLS, además de filtrar por `owner_id` en el código.
   - Permisos: primero `REVOKE ALL` y después solo las columnas necesarias.
   - Los estados con valor probatorio (facturas confirmadas, presentaciones, auditoría) son inmutables para el cliente.
   - Todo el esquema está en `supabase/migrations/`.
4. **Aislamiento respecto a ECC** (`docs/BUSINESS-SCOPE.md`):
   - Repositorio, dominio, marca y estrategia SEO propios.
   - Proyecto de Supabase, buckets, Stripe y listas de correo propios. ECC hoy no usa Supabase. El proyecto de Supabase de esta app debe ser distinto también del de Work European Mobility, del que se adaptó `src/lib/supabase/*`.
   - No se comparte ninguna base de datos. La venta cruzada se hace por enlace contextual con UTM (`SisterReferral`), sin datos personales. Transferir un expediente exigirá consentimiento expreso y alta en la plataforma de destino.
   - Reutilizar código entre ambos es lícito (mismo titular) y se documenta en `docs/REUSE-AND-LICENSE-AUDIT.md`. Lo deseable es que ECC tome de este motor los plazos fiscales nacionales para que los calendarios no diverjan (pendiente de autorización para tocar su repositorio).
5. **Límites de un solo proceso:**
   - Limitador de peticiones en memoria con IPv6 agrupada por /64, IP validada y tamaño acotado.
   - Cuerpos de petición con tope en streaming.
   - Con varias instancias, el limitador pasa a Postgres.
   - El proxy inverso de Hostinger debe fijar `X-Forwarded-For` y limitar el cuerpo a unos 1 MB en `api.` y `mcp.` (pendiente de verificar).

## Consecuencias

- Hay que configurar DNS y SSL para los tres hosts en Hostinger.
- Toda migración futura debe repetir el `REVOKE` de los privilegios por defecto de Supabase.
- Cambiar una regla fiscal obliga a subir la versión del motor o del calendario; el `calculationId` depende de esa versión.
