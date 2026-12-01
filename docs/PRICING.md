# Planes, precios y límites

Estado: **precios propuestos, pendientes de validación económica.** Stripe solo en modo prueba; `BILLING_ENABLED` apagado: nadie paga y los límites NO se aplican (todo el área privada está abierta).

## Planes (precios SIN IVA; IVA 21 % se muestra aparte antes de pagar)

| Plan | Lema | Mensual | Anual | Contratación |
|---|---|---|---|---|
| Gratis | Entiende tus impuestos | 0 € | 0 € | Registro |
| Digital | Controla y gestiona tus impuestos | 9,90 € (11,98 € con IVA) | 99 € | Autoservicio (Stripe Checkout) |
| Pro | Automatiza y optimiza tu fiscalidad | 19,90 € (24,08 €) | 199 € | Autoservicio |
| Con asesor | Delega tus obligaciones fiscales | desde 39,90 € | desde 439 € | Tras hablar con nosotros, hoja de encargo. **Servicio profesional sin abrir: «Bajo encargo · próximamente»** |

Niveles internos de «Con asesor» (informativos; no se cobran en línea): Esencial 39,90 €, Completo 59,90 €, Avanzado 89,90 € al mes. Solo mensual definido; el anual «desde 439 €» es el del nivel de entrada.

## Límites por plan (valores por defecto, `src/content/pricing.ts`)

| Límite | Gratis | Digital | Pro | Con asesor |
|---|---|---|---|---|
| Escaneos con IA | 3 de prueba | 50/mes | 250/mes | 250/mes |
| Consultas al asistente | 10/mes | 100/mes | 500/mes | 500/mes |
| Almacenamiento | 100 MB | 2 GB | 10 GB | 10 GB |
| Simulaciones guardadas | 5 | 100 (tope duro de la base de datos) | 100 | 100 |
| Operaciones manuales | 20/mes | sin límite | sin límite | sin límite |
| MCP privado | no | no | sí | sí |

## Fuente única

```
src/content/pricing.ts            valores por defecto del código (planes, precios, límites, textos)
src/content/plan-matrix.ts        la matriz de funciones (23 filas) + qué existe de verdad (`built`)
src/server/billing/entitlements.ts  código ← plan_config (admin) ← user_plan_overrides (admin, por usuario)
src/server/billing/features.ts    qué plan abre cada función (usa entitlements)
src/server/billing/limits.ts      topes de uso que hace cumplir el servidor
```

Lo usan: `/precios/`, la portada (adelanto), `/app/plan/`, el checkout, `/admin/planes/`, y la autorización del servidor.

### Regla de la matriz (vinculante)

La matriz solo presenta como disponible lo que existe en el código. Cada fila declara lo que cada plan incluirá y, aparte, `built` con su prueba (`evidence`). Una fila no construida sale «Próximamente» en TODOS los planes que la llevarán (nunca tic ni límite); un servicio profesional sale «Bajo encargo · próximamente». Lo comprueba `tests/unit/plan-matrix.test.ts` y `tests/e2e/precios.spec.ts`. El asistente (`built: "assistant"`) solo figura como disponible si `ASSISTANT_ENABLED=true` y hay clave de Anthropic.

**Para abrir una fila:** construir la función, ponerla bajo su `FeatureId` en `features.ts` si es de pago, cambiar `built` a `true` con su prueba y ajustar el test. Filas hoy «Próximamente»: Escaneos mediante IA, Autocompletado documental (la lectura de documentos la construye otro agente; ábrase al integrarla), Amortizaciones, Importación documental masiva, Buzón de facturas, Conciliación bancaria, Predicción de tesorería y MCP privado. Servicio: Revisión profesional y Presentación tributaria.

## Qué se hace cumplir en el servidor (solo con el cobro abierto)

**Dos interruptores, ambos al abrir el cobro:** `BILLING_ENABLED=true` en el entorno (funciones por plan y avisos en la web) y «Activar la aplicación de límites» en `/admin/planes/` (`billing_config.enforce_limits`, disparadores de la base de datos). Apagados, todo está abierto.

- **En la base de datos (fuente de verdad):** disparadores `BEFORE INSERT` en `invoices` (operaciones manuales al mes natural de Madrid), `simulations` (simulaciones guardadas) y `documents` (almacenamiento: suma de `size_bytes`). Leen los límites efectivos con `app_private.effective_limits` (plan por defecto ← `plan_config` ← excepción vigente; plan efectivo = el más alto entre suscripción al corriente y excepción) y toman un bloqueo por usuario, así que dos altas simultáneas o una llamada directa a la API no superan el tope. `size_bytes` lo declara el cliente, pero si el objeto existe en `storage.objects` se usa SU tamaño real. Los defaults de SQL (`plan_default_limits`) duplican los de `pricing.ts`: `tests/unit/plan-limits-db.test.ts` falla si se desalinean. La web comprueba antes (`limits.ts`) para dar un mensaje amable y traduce el error `plan_limit:*` de la base de datos.
- **No aplicados por ningún código todavía** (el admin los marca «no aplicado aún»): `aiDocumentsPerMonth` (la función no existe) y `mcpCallsPerDay`.
- **Asistente:** su cupo mensual atómico usa ahora el límite efectivo del usuario (`featureAccess().limits`), con los ajustes de `/admin/planes/` y su excepción.
- **Precio mostrado = precio cobrado:** el checkout y el cambio de plan por el Portal se niegan (`PriceMismatchError`) si el `unit_amount` del Price de Stripe no es el importe mostrado. La condición de fundador solo se muestra en «Plan y suscripción» si el Price de su suscripción en Stripe es el precio fijado.

(Resumen previo:)

- Funciones por plan (`features.ts`): libros e informes, hoja de presentación 303/130, panel/reserva, «¿Por qué esta cifra?», renta, importador, decisiones, avisos. Páginas, acciones y `/api/libros`, `/api/informes`.
- Topes (`limits.ts`): simulaciones guardadas, operaciones manuales al mes (alta manual), almacenamiento (subida de justificantes).

Con los cobros cerrados no se consulta nada y no se limita nada.

## Configuración sin desplegar: `/admin/planes/`

Migración `20261201001200_plan_config.sql` (**no aplicada**): `plan_config` (precio mostrado y límites por plan) y `user_plan_overrides` (plan concedido, límites propios, fundador con precio fijado, caducidad, nota interna). Funciones SQL solo para `service_role`, auditadas en `admin_audit_log` en la misma transacción.

- Cambiar un precio aquí cambia lo que se **muestra**. **Stripe cobra lo que dice su Price**: para cambiar un cobro, actualizar los importes de `scripts/stripe-setup.mjs` y ejecutarlo (crea el Price nuevo; el antiguo se archiva a mano). Nunca se cobra un importe a medida.
- Una excepción con plan concedido da acceso a las funciones, no crea suscripción ni cobra. Nunca rebaja una suscripción mejor. Caducada, no concede nada.
- Fundador: marca + precio fijado (se muestra en «Plan y suscripción»). El precio real lo marca el Price de Stripe de su suscripción.

## «Plan y suscripción» (`/app/plan/`)

Tarjeta del plan (precio con IVA, fin de periodo, aviso de cancelación + «Reactivar»), próximo cobro (vista previa de factura de Stripe; si no responde, estimación marcada), medidores de uso con contadores reales (asistente, almacenamiento, operaciones, simulaciones), planes disponibles con elección mensual/anual, cambio de plan y método de pago/facturas vía **Portal de Stripe** (el cambio abre directamente la confirmación con `flow_data`; si Stripe no lo admite, el portal normal), flujo de baja (motivo, alternativas, siempre al final del periodo). La programación de un cambio a futuro la hace el Portal: no tenemos código propio de «plan futuro».

## Pendiente de decisión del titular

1. Términos reales de «cliente fundador» (la pregunta frecuente de `/precios/` ya no promete nada general: es una condición que asignamos nosotros).
2. Anual de los niveles Completo y Avanzado, y si «desde 439 €» debe seguir mostrándose.
3. Topes de simulaciones de los planes de pago (hoy 100, el tope duro de la tabla).
4. Cobrar el IVA correcto a quien resida en Canarias, Ceuta o Melilla (hoy solo se avisa «consúltanos»; no hay lógica fiscal nueva).
5. Validación económica de todo lo anterior (`docs/MASTER-PROMPT.md` §16) antes de activar cobros.
