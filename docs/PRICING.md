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
- **Precio mostrado = precio cobrado:** el checkout, el cambio de plan y la compra de paquetes se niegan (`PriceMismatchError`) si el `unit_amount` del Price de Stripe no es el importe mostrado. La condición de fundador solo se muestra en «Plan y suscripción» si el Price de su suscripción en Stripe es el precio fijado.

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

Tarjeta del plan (precio con IVA, fin de periodo, aviso de cancelación + «Reactivar», cambio programado + «Retirar el cambio»), próximo cobro (vista previa de factura de Stripe; si no responde, estimación marcada), medidores de uso con contadores reales (asistente, almacenamiento, operaciones, simulaciones), planes disponibles con elección mensual/anual (con el precio de fundador si le corresponde), **cambio de plan en nuestra pantalla `/app/plan/cambiar/`** (ver abajo), paquetes adicionales, método de pago/facturas vía **Portal de Stripe** (el portal ya no ofrece cambiar de plan: `subscription_update` apagado en `scripts/stripe-setup.mjs`) y flujo de baja (motivo, alternativas, siempre al final del periodo).

## Cambio de plan, prorrateo e IVA (`src/server/billing/plan-change.ts`)

`/app/plan/` → «Cambiar a…» lleva a `/app/plan/cambiar/?plan=…&interval=…`, que **calcula con Stripe y enseña base, IVA y total antes de confirmar**. Nada se cobra hasta pulsar «Confirmar».

- **Subida** (plan superior, o el mismo plan de mensual a anual): se cobra **al instante** el prorrateo. La vista previa es `invoices.createPreview` con `proration_behavior: always_invoice` y una `proration_date`; al confirmar se aplica con `subscriptions.update` con **esa misma fecha**, así el importe cobrado es el visto. `payment_behavior: error_if_incomplete`: si el pago falla, el plan no cambia. Clave de idempotencia por suscripción + Price + fecha. La renovación siguiente se muestra «estimada» (precio del plan + IVA efectivo de la vista previa).
- **Bajada** (plan inferior, o el mismo plan de anual a mensual): **no se cobra ni se abona nada hoy**. Se programa para el final del periodo ya pagado con un `subscription_schedule` (tramo actual hasta su fin + tramo de **un** periodo del plan nuevo con `end_behavior: release`, ambos con los descuentos de la suscripción; el tramo lleva `app_plan`/`app_interval` en su metadata y de ahí sale el «cambio programado» de `subscriptions.pending_*`). La vista previa muestra la renovación con el plan nuevo calculada por Stripe (IVA incluido). Se puede **retirar** antes de la fecha. Mientras un calendario gobierna la suscripción Stripe rechaza cambiarla o cancelarla, así que se libera siempre que deja de hacer falta: **al empezar el tramo del plan nuevo** (el webhook `customer.subscription.updated` / `subscription_schedule.*` / `invoice.paid` libera los calendarios nuestros sin tramos futuros, `schedule.ts`), y como red de seguridad **antes de cancelar o reactivar** (`subscription.ts`; cancelar guarda la bajada retirada en la `metadata` de la suscripción (`app_pending_*`, en la misma llamada que cancela), avisa al cliente en /app/plan/ y **reactivar la vuelve a programar** (si no se puede, lo avisa); si la cancelación falla tras liberar, se restaura al momento). Una subida posterior libera el calendario antes de aplicarse y, **si el cobro falla, vuelve a programar la bajada** (solo si la suscripción sigue en su Price). La clave de idempotencia del calendario incluye la operación (fecha de prorrateo y, al restaurar, el id del calendario liberado, para que reenviar el formulario tras un pago fallido no reciba el calendario ya liberado) para no recibir un calendario liberado al reprogramar tras «Retirar». Si el cambio se cobra pero falla reflejarlo en la base de datos, la pantalla lo dice («no lo repitas») y el webhook/la conciliación lo reflejan.
- **Derechos**: una bajada solo se programa si lo que el usuario ya tiene guardado **cabe** en el plan nuevo (almacenamiento y simulaciones guardadas, con sus excepciones propias; `loadLimitsForPlan`). Si no, se enseña qué sobra y el botón queda desactivado. Solo se cambia entre planes de autoservicio (Digital y Pro); «Con asesor» no se cambia aquí.
- **Nunca se cobra el importe del cliente**: el formulario envía `expectedCents` y `prorationDate`; el servidor recalcula, y si el total difiere (o la fecha tiene más de 15 minutos o es futura) no hace nada y enseña el importe nuevo. Mostrado = cobrado: el Price de destino ha de tener exactamente el importe mostrado, en euros y del periodo (`assertPriceMatches`), si no, `PriceMismatchError`.
- IVA: se mantiene el tipo de `STRIPE_TAX_RATE_IVA` (el mismo del Checkout) en los elementos cambiados. Stripe Tax automático **no** se usa (decisión pendiente del titular, ver abajo).

## Conciliación con Stripe y reproceso de eventos (`events.ts`, `reconcile.ts`)

- **Webhook** (`/api/stripe/webhook`): firma verificada con el SDK; cada evento se reclama en `stripe_webhook_events` (`claim_stripe_event`: idempotente y atómico). Todo lo que aplica es idempotente y **relee la suscripción actual de Stripe**, así los eventos duplicados o desordenados no dejan un estado viejo; la baja tardía de una suscripción ya sustituida no borra la vigente. Si falla, queda `failed` con el motivo (sin datos personales) y responde 500 (Stripe reintenta). Eventos nuevos: `subscription_schedule.*` (cambio programado) y pagos únicos de paquetes.
- **Reproceso**: no se guarda el contenido del evento (datos personales): se relee de Stripe por su id (`events.retrieve`, 30 días). Automático con espera de 2^intentos minutos (tope 6 h) y 8 intentos; los «recibidos/en proceso» atascados más de 15 min también. Un evento de suscripción, calendario o factura que Stripe ya no conserva se da por cubierto por la conciliación; uno de **paquetes o de riesgo** (`checkout.session.*`, `charge.*`, `radar.*`) no lo cubre ninguna conciliación: queda `failed`, visible en el admin y sin más reintentos automáticos, para revisarlo a mano. Botón «Reprocesar» (uno o todos, forzado) en `/admin/suscripciones/#conciliacion`.
- **Conciliación**: compara cada `subscriptions` con Stripe (plan, estado, fin de periodo, cancelación, periodo de cobro), busca las que Stripe tiene vivas y aquí no constan y las que aquí constan y Stripe no conoce. Con `repair` las corrige con la misma sincronización del webhook (Stripe manda). Informe en `billing_reconciliation_runs` / `billing_discrepancies` (sin duplicar: un desajuste abierto se actualiza y se cierra solo cuando desaparece). Una sola ejecución a la vez. Aviso rojo en `/admin/` y `/admin/suscripciones/`.
- **Cron**: `POST /api/stripe/reconcile` con `Authorization: Bearer $BILLING_CRON_SECRET` (24+ caracteres, comparación en tiempo constante; sin él, 401). `?repair=0` solo informa. Recomendado cada hora desde el planificador del hosting. Hasta que se programe, el botón «Conciliar ahora» hace lo mismo.

## Clientes fundadores (`founder.ts`)

- Configurable en `/admin/planes/#fundadores`: por plan (Digital, Pro) precio mensual y anual de fundador (céntimos, sin IVA) y **fecha límite** de la oferta (columnas `plan_config.founder_*`, RPC `admin_set_plan_founder` auditada).
- Mientras la fecha no ha pasado, quien contrata por primera vez ve y paga el Price de fundador (`<plan>_<periodo>_founder`); al confirmarse el pago, `sync.ts` lo marca como **fundador** en `user_plan_overrides` con el precio fijado. La ventana solo vale para la **primera contratación real** (`isFirstPurchase`: nuestra fila no registra ninguna suscripción, tampoco cancelada, y Stripe no tiene ninguna para su cliente; ante un fallo se asume que no): quien cancela y vuelve paga el precio normal. Un suscriptor que cambia de plan o periodo tampoco la recibe: un suscriptor que cambia de plan o de periodo no se hace fundador por ello, y si el admin le quitó la marca (fila con `founder = false`) una sincronización de la misma suscripción no la repone (solo se marca al contratar, o se refresca el precio si ya lo es). Quien ya es fundador **conserva su precio**: su suscripción sigue en su Price (un Price de Stripe no cambia nunca aunque aquí se cambie el de los nuevos) y en los cambios de plan se le aplica el Price de fundador del plan destino si existe. Pasada la fecha, los nuevos pagan el normal.
- Mostrado = cobrado: si el Price de fundador de Stripe no tiene el importe fijado, el checkout y el cambio se niegan. **El plan de un Price sale de su metadata (`app_plan`, `app_interval`, `app_founder`), no de su `lookup_key`**: al crear el Price de un nuevo importe la `lookup_key` pasa al nuevo y el antiguo (donde siguen los fundadores actuales) la pierde. `stripe-setup.mjs` pone la metadata en todos los Prices y completa los existentes; la `lookup_key` queda solo de respaldo. Una suscripción viva con un Price que no se reconoce **nunca se degrada a «free»**: se deja el plan como estaba, se audita (`billing.price_unrecognized`) y la conciliación la marca como discrepancia abierta sin repararla. Un pago de paquete ya reembolsado del todo no concede créditos al reprocesar su evento (se comprueba en Stripe). Crear los Prices: `FOUNDER_PRICES='{"digital":{"monthly":690,"yearly":6900}}' STRIPE_SECRET_KEY=… node scripts/stripe-setup.mjs` (los mismos importes que en el admin).
- «Excepciones por usuario» sigue sirviendo para marcar a mano a un fundador (la marca da derecho al precio de fundador de cualquier oferta con precio, abierta o cerrada).

## Paquetes adicionales (`addons.ts`)

- Catálogo en `addon_packs` (editable en `/admin/planes/#paquetes`): texto, cantidad, precio sin IVA, días de validez (vacío = no caduca) y «a la venta». **Hoy solo amplían las lecturas de documentos con IA** (`ai_documents`): es el único consumo conectado. Paquete propuesto y **desactivado**: `scans_25` (25 lecturas, 4,90 € + IVA, caducan al año; precio y regla pendientes del titular).
- Compra: Checkout de **pago único** (`mode: payment`, sin `payment_method_types`, factura de Stripe) con el Price `addon_<id>`; se niega si su importe no es el mostrado. Los créditos se conceden con `checkout.session.completed`/`async_payment_succeeded` (`grant_addon_purchase`, único por sesión de Checkout, idempotente); el paquete sale del Price pagado, nunca de metadatos. Un reembolso total (`charge.refunded`) retira los créditos sin gastar.
- Cuota: `document_consume_ocr` gasta **primero la cuota del plan** y, agotada, los créditos que antes caducan; `document_refund_ocr` devuelve la lectura al paquete si el último gasto de los últimos 30 min salió de él. Los créditos caducados no cuentan. El titular los ve en «Plan y suscripción → Paquetes adicionales» y en el escáner; el admin, las compras en `/admin/planes/#paquetes`.

## Variables de entorno y acciones en Stripe (nuevas)

- `BILLING_CRON_SECRET` (24+ caracteres aleatorios): autentica el cron `POST /api/stripe/reconcile`. Sin él la ruta responde 401.
- Re-ejecutar `scripts/stripe-setup.mjs`: añade los eventos `subscription_schedule.*` al webhook, apaga el cambio de plan del portal y crea los Prices de paquetes (`addon_<id>`) y, si se pasa `FOUNDER_PRICES`, los de fundador. Después, **activar** el paquete y la oferta en `/admin/planes/` (hasta entonces no se vende nada).
- Aplicar la migración `20261201001500_billing_reconciliation_founders_addons.sql` (sin aplicar, como las anteriores) **antes** de desplegar este código: las lecturas de `subscriptions` piden columnas nuevas.

## Pendiente de decisión del titular

1. Términos reales de «cliente fundador»: importes, fecha límite y si la marca se pierde al cancelar (hoy se conserva; el admin puede quitarla en «Excepciones»). La pregunta frecuente de `/precios/` no promete nada general.
   - Precio y regla de caducidad de los paquetes (propuesta `scans_25`: 4,90 €, 12 meses) y si habrá paquetes de otras cuotas (asistente, almacenamiento).
   - Stripe Tax automático en lugar del tipo fijo `STRIPE_TAX_RATE_IVA` (necesitaría registros fiscales en Stripe y la ubicación del cliente).
2. Anual de los niveles Completo y Avanzado, y si «desde 439 €» debe seguir mostrándose.
3. Topes de simulaciones de los planes de pago (hoy 100, el tope duro de la tabla).
4. Cobrar el IVA correcto a quien resida en Canarias, Ceuta o Melilla (hoy solo se avisa «consúltanos»; no hay lógica fiscal nueva).
5. Validación económica de todo lo anterior (`docs/MASTER-PROMPT.md` §16) antes de activar cobros.
