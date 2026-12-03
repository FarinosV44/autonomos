# Facturas emitidas listas para VeriFactu (sin emitir todavía)

Estado a 2026-12-01 (migración `20261201000800`, motor 0.8.0). **Este documento describe la preparación de los datos. No dice que la aplicación cumpla ni que vaya a cumplir ninguna obligación de facturación.**

> **Actualización 03/12/2026 (fase 1 del núcleo VERI*FACTU):** ya existen el núcleo puro (huella, registros, XML, QR), las tablas de registros encadenados y la función de servidor que rellena las columnas `vf_*`. Diseño, fuentes y alcance en `docs/VERIFACTU.md`. Sigue sin haber pantalla de emisión ni envío a la AEAT. Lo que sigue describe el estado previo y las reglas que se mantienen.

## Qué NO se hace ahora

- No hay emisor de facturas: la aplicación **registra** facturas emitidas (a mano o importadas); no las genera, no las firma, no calcula huellas, no genera QR, no genera XML ni envía nada a la AEAT.
- Las columnas reservadas para encadenar registros existen pero están **siempre vacías**: nada las rellena y el cliente no tiene permiso para escribirlas.
- Emitir facturas con un sistema informático propio exige, según la normativa de sistemas informáticos de facturación (Real Decreto 1007/2023 y Orden HAC/1177/2024), que el productor del software emita una **declaración responsable** de que el sistema cumple los requisitos. Eso queda **fuera del alcance** de esta unidad y necesita revisión jurídica antes de plantear un emisor. Los plazos de aplicación han cambiado por normas posteriores (véase `/factura-electronica-obligatoria/` y `docs/PROGRESS.md`): **no verificados aquí**.

## Qué datos ya tiene una factura emitida

| Dato | Columna (`public.invoices`) | Quién lo escribe hoy |
|---|---|---|
| Serie | `series` (≤ 20) | El cliente (formulario «Ingreso») |
| Número | `number` (≤ 60) | El cliente |
| Fecha de expedición | `issue_date` | El cliente |
| Cliente y NIF | `counterparty_name`, `counterparty_tax_id` | El cliente |
| Base, tipo, cuota, retención y total (en céntimos) | `base_cents`, `vat_rate`, `vat_cents`, `withholding_*`, `total_cents` | El servidor, con `buildInvoiceRow` / `invoiceAmounts` |
| Factura rectificativa | `is_rectifying`, `rectifies_invoice_id` | (esquema ya existente; sin pantalla todavía) |
| Estado, vencimiento y fecha de cobro | `payment_status` (`unknown`/`pending`/`paid`), `due_date`, `payment_date` | El cliente (son los únicos datos que cambian en una emitida confirmada) |
| Huella del registro | `vf_hash` (nulo) | **Nadie** (reservado) |
| Huella del registro anterior | `vf_prev_hash` (nulo) | **Nadie** (reservado) |
| Posición en la cadena | `vf_chain_seq` (nulo, ≥ 1) | **Nadie** (reservado) |
| Instante de generación del registro | `vf_generated_at` (nulo) | **Nadie** (reservado) |

Las cuatro columnas `vf_*` no tienen `GRANT` de inserción ni de actualización para `authenticated`: solo las podría escribir el servidor (rol de servicio) el día que exista un emisor. No se ha elegido el algoritmo ni el formato de la huella: hasta que haya un diseño aprobado, son solo un hueco en el esquema.

## Reglas que ya se cumplen y conviene mantener

1. **Numeración por serie**: el motor (`analyzeInvoiceNumbering`, `packages/tax-engine/src/modules/cobros.ts`) detecta saltos, repetidos y fechas fuera de orden por serie, prefijo y ejercicio; una factura anulada ocupa su número. Es una **detección**, no un bloqueo: no hay restricción de unicidad por serie y número (los datos importados pueden traer repetidos). Antes de emitir habrá que añadir un índice único `(owner_id, coalesce(series, ''), number, año)` sobre facturas emitidas no anuladas y decidir cómo se reservan los números (secuencia por serie con bloqueo).
2. **Una factura encadenada no se corrige ni se anula por el cliente**: con `vf_hash` informado, `edit_invoice` solo admite datos de cobro (`payment_status`, `due_date`, `payment_date`) y `invoices_guard` impide cualquier otro cambio, incluida la anulación (`status = 'void'`). La corrección debe hacerse con una factura rectificativa y la anulación necesitará su propio registro de anulación: **pendiente de diseñar** cuando exista el emisor.
3. **Trazabilidad**: toda corrección de una factura queda en `invoice_corrections` (campo, valor anterior y nuevo, origen y usuario), escrita por un disparador que el cliente no puede saltarse. La pantalla `/app/facturas/[id]/` la muestra.
4. **Inmutabilidad para el cliente**: una factura EMITIDA y confirmada solo admite cambios en los datos de cobro (estado, vencimiento y fecha de cobro); cualquier otro cambio (importe, fecha, número, cliente) exige una factura rectificativa y `edit_invoice` lo rechaza (`issued_requires_rectification`), con aviso en la pantalla. Los gastos confirmados se corrigen por `edit_invoice` y `review_invoices` (lista cerrada de campos, titular y segundo factor comprobados; `review_invoices` solo toca gastos «por revisar»). Además, si el trimestre de la factura (antiguo o nuevo) tiene una presentación del 303, 130, 111 o 115 en estado `filed` o `receipt_received`, no se corrige, no se anula y no se revisa. `direction`, `owner_id`, `status` y `vf_*` no se pueden modificar por estas funciones.
5. **Importes en céntimos enteros** y cálculo de cuota, retención y total en un único punto (`src/lib/invoice-row.ts`).

## Lista para el día en que se decida emitir

- [ ] Revisión jurídica del alcance (¿software de facturación propio o recomendar uno ya declarado?) y de la declaración responsable.
- [x] Diseño del registro de facturación y de anulación; algoritmo y formato de la huella; reloj y zona horaria (`docs/VERIFACTU.md`).
- [x] Reserva atómica de números por serie e índice único (punto 1; migración `20261203000100`).
- [ ] Registro de anulación propio para facturas encadenadas (hecho en el servidor: `voidRegisteredInvoice`; falta la pantalla) y pantalla de factura rectificativa (hoy no existe: las emitidas confirmadas solo cambian sus datos de cobro).
- [ ] Generación de QR, envío a la AEAT (o conservación) y gestión de errores de remisión.
- [x] Pruebas de cadena (huella N depende de la N-1) y de concurrencia. Recuperación tras errores de remisión: fase 2.
- [ ] Revisión de privacidad: qué datos viajan a la AEAT y cuáles se conservan.
