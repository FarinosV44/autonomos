# Derechos de acceso, portabilidad y supresión (issue #34)

Desde Ajustes → «Tus datos» (`/app/ajustes/#datos`) la persona titular puede **descargar todos sus datos** (arts. 15 y 20 RGPD) y
**borrar su cuenta** (art. 17). Migración **sin aplicar**: `supabase/migrations/20261202000100_data_rights.sql`.

> **Pendiente de revisión jurídica (#38).** Lo que se conserva, su plazo, la base legal y la decisión sobre la suscripción son una
> propuesta técnica razonada, no asesoramiento jurídico. No se debe abrir a usuarios reales sin esa revisión (ver «Decisiones
> pendientes»).

## 1. Exportación (acceso y portabilidad)

`POST /api/cuenta/exportar` (botón «Descargar todos mis datos»). Código: `src/server/privacy/export*.ts`, `zip.ts`.

- **Qué incluye** (`EXPORT_SPECS`, una sola lista): perfil, facturas (+ `datos/facturas.csv` para Excel), correcciones de facturas,
  documentos (datos y lectura **más los archivos del bucket**), simulaciones, alertas por plazo, recordatorios, presentaciones,
  reglas de clasificación, conversaciones y mensajes del asistente, saldos, uso mensual, suscripción, condiciones de plan, compras de
  paquetes, consultas y sus mensajes, conexiones de IA, claves de API (solo el prefijo) y registro de actividad; además
  `cuenta.json`, `consentimientos.json`, `manifiesto.json` y `LEEME.txt`. Formato: JSON UTF-8 (importes en céntimos) + CSV.
- **Qué no incluye:** contraseñas, `key_hash` de las claves, notas internas de administración, testigos de proceso (`lease_token`),
  identificadores de pago de Stripe de las compras de paquetes, identificadores de otras personas (el autor de un mensaje del equipo se
  indica como «equipo»), ni ninguna fila de otro titular. Los identificadores de Stripe de **su propio** cliente y suscripción sí van.
- **Cómo se protege:** se genera en el servidor con el **cliente de sesión** (RLS, política `mfa_required` y política del bucket), nunca con
  `service_role`. Orden: sesión → segundo factor (aal2 si tiene factor verificado) → mismo origen (CSRF) → límite por minuto y usuario
  (`RATE_LIMIT_DATA_EXPORT_PER_MIN`, 2 por defecto) → ZIP en streaming. Siempre se filtra por la columna del titular (un administrador ve
  más filas por RLS, pero aquí nunca se piden) y se descartan después las filas ajenas, con aviso en el registro. Si el perfil no llega
  (RLS lo ha denegado) la exportación falla en lugar de entregar un ZIP vacío. Cada exportación deja una fila en `audit_log` solo con el
  tipo de acción.
- **Topes:** 20.000 filas por sección, 300 MB y 5.000 archivos de documentos por ZIP, sin ZIP64. Lo que no cabe se **declara** en
  `manifiesto.json` (`documentos.no_incluidos`, con el motivo) y en `avisos`; nunca se omite en silencio.
- **Garantía contra el esquema:** `tests/unit/data-export-rls.test.ts` ejecuta las consultas con el rol del titular sobre todas las
  migraciones y **falla si aparece una tabla con titular** que no esté en `EXPORT_SPECS` ni en `EXPORT_EXCLUDED` (con su motivo).

## 2. Borrado de cuenta (supresión)

Acción de servidor `deleteAccount` (`src/app/app/ajustes/datos-actions.ts`).

### Confirmación reforzada
1. Sesión y segundo factor si lo tiene (`requireSessionUser`), límite de 5 intentos por minuto.
2. **Frase escrita:** `BORRAR MI CUENTA` (sin importar mayúsculas ni espacios).
3. **Reautenticación** (`src/server/privacy/reauth.ts`), medida con el `amr` del JWT **verificado de esta sesión** (método y marca de tiempo
   de cada autenticación; `sessionMfaState().amr`), no con `user.last_sign_in_at` (que es de la cuenta y lo refresca cualquier otra sesión):
   - Un código TOTP **nuevo** verificado ahora, **solo si el factor verificado es anterior a la autenticación primaria de esta sesión**
     (`factor.created_at` < primera marca de `amr` que no sea un segundo factor). Un TOTP activado durante la propia sesión no vale: quien
     tiene la sesión puede activar uno suyo. Sin `amr` verificable o sin fecha del factor, no se confía en él (falla cerrado).
   - Si no, con contraseña: la contraseña comprobada ahora con un cliente aparte.
   - Con proveedor externo (Google) y sin factor anterior: la autenticación primaria de **esta sesión** de hace menos de 10 minutos (un TOTP
     añadido después no refresca el inicio).
4. No se puede borrar una cuenta del equipo (`staff`) ni con una consulta o encargo profesional en curso (`quoted`, `accepted`,
   `in_progress`, `waiting_client`): se cierra o se cancela antes. **Se vuelve a comprobar al reanudar y antes de cada paso irreversible**
   (Stripe, bloqueo, archivos; `erase_account_recheck`): si ha cambiado la situación, no se toca nada más, queda `last_error = open_cases` y el
   cron **deja de reintentar** esa solicitud hasta que el encargo se cierre.

### Proceso reanudable
Estado en `account_erasures` (sin clave foránea a la cuenta: sobrevive al borrado). Pasos, cada uno idempotente y anotado:

| Paso | Qué hace | Si falla |
| --- | --- | --- |
| `begin` | Abre la solicitud (o recupera la que está en curso) | Nada tocado |
| `stripe_done` | Caduca los Checkout abiertos del cliente y cancela **todas** sus suscripciones no terminadas **de inmediato** (`subscriptions.list({customer, status:'all'})`; libera antes un calendario de bajada programada) | La cuenta queda **intacta y con acceso**; se avisa en pantalla y en Ajustes aparece «borrado a medias» |
| `locked` | Bloquea el acceso en Auth (`ban_duration`) | Se reanuda |
| `storage_done` | Borra los archivos bajo `<uid>/` en el bucket (listado **recursivo**, con subcarpetas) | Se reanuda |
| `data_erased` | `erase_account_data`: conserva lo legal y borra el resto, **en una transacción** | Se reanuda |
| — | Repite el borrado del bucket (lo subido entre medias no queda huérfano) y borra el usuario de Auth (`service_role`) | Se reanuda |
| `completed` | `erase_account_finish`: desvincula la solicitud (`user_id = null`) y escribe la auditoría | Se reanuda |

Un fallo guarda **solo un código corto** (`stripe_failed`, `storage_failed`…), nunca el mensaje del proveedor. La función SQL no borra datos
si no consta que se borraron los archivos antes. Reanudación: **el cron reanuda solo** (`POST /api/cuenta/borrado/reanudar`, `Authorization: Bearer <BILLING_CRON_SECRET>`, cada 10-15 minutos
recomendado): retoma las solicitudes sin movimiento desde hace 5 minutos (salvo las detenidas por un encargo abierto o una cuenta del equipo) y
depura lo conservado cuyo plazo venció. Mientras el acceso no está bloqueado, el usuario también puede volver a confirmar, o **anular** la
solicitud desde Ajustes (`erase_account_cancel`: solo en `started` y `stripe_done`; una suscripción ya cancelada no se reactiva). Tras el
bloqueo ya no puede entrar: los textos le dicen que se completará sola. **El cron no está programado** (pendiente del titular): sin él, los
textos de «se reanudará solo» no son ciertos.

### Qué se borra
Todo lo ligado al perfil por cascada: perfil, documentos y sus archivos, facturas recibidas y borradores y sus correcciones, simulaciones,
presentaciones, recordatorios, alertas, suscripción local, contadores, claves y conexiones, conversaciones del asistente, reglas, saldos,
excepciones de plan, compras de paquetes, expedientes cerrados y sus mensajes y el usuario de Auth. Las filas de consumo
(`assistant_usage`, `document_usage`) y de conciliación quedan **sin titular** (coste agregado). El registro de actividad (`audit_log`) sigue
siendo de solo inserción pero se **desvincula**: `client_id`, `actor_id` y `subject_id` pasan a nulos (única modificación permitida, solo
dentro de `erase_account_data`).

### Qué se conserva, con su plazo
| Qué | Dónde | Base | Plazo propuesto |
| --- | --- | --- | --- |
| Facturas **emitidas** no borrador (incluidas anuladas) y cualquier registro con `vf_hash` (VeriFactu), con su traza de correcciones y los datos del emisor (nombre y NIF) | `retained_invoices` | Art. 30 Código de Comercio (6 años), arts. 66 y 70 LGT (4 años de prescripción), obligaciones de facturación | Hasta el **1 de enero del año de emisión + 7** (fin del sexto año natural posterior) |
| Datos de facturación de Stripe: id de cliente, plan, estado, periodo, id de suscripción y compras de paquetes (importes y referencias de pago) | `retained_billing` | Art. 30 Código de Comercio y obligaciones contables propias | Hasta el **1 de enero del año del borrado + 7** |

Lo conservado queda **bloqueado y desvinculado del acceso**:
- sin clave foránea hacia la cuenta (se puede borrar el usuario de Auth sin arrastrarlo);
- sin política ni permiso para `anon`, `authenticated` (ni el titular, ni personal, ni administradores) y solo `SELECT` para `service_role`;
- disparadores que impiden `UPDATE`, `DELETE` y `TRUNCATE` hasta que `retain_until` vence (tampoco `service_role`); solo
  `purge_expired_retention()` borra, y solo lo vencido.

No se conservan las **facturas recibidas**: la obligación de guardarlas es de la persona titular (que puede descargarlas antes), no nuestra.
Tampoco se conserva ningún dato para otros fines. `retained_invoices.former_owner_id` conserva el identificador anterior solo para
reconstruir la cadena de registros VeriFactu por emisor.

### Suscripción de Stripe: decisión
**Cancelación inmediata, sin prorrateo ni factura final** (`subscriptions.cancel`, `prorate: false`, `invoice_now: false`). Motivos: la
cuenta deja de existir y no hay nada que servir hasta el fin del periodo; cancelar al final del periodo dejaría un cobro futuro vivo sobre una
cuenta borrada y obligaría a conservar acceso. Consecuencia: **no se devuelve la parte no consumida del periodo** (el texto de la pantalla
lo dice y ofrece escribir a Contacto). El cliente de Stripe **no se borra** (Stripe conserva sus facturas y nosotros las referencias legales).
Un evento tardío de ese cliente con la suscripción **terminada** (la cancelación que pedimos) se ignora sin marcar error (`isErasedCustomer`);
con una suscripción **viva**, un pago de paquete cobrado o una factura cobrada **después** del borrado, **no se ignora**: queda una fila abierta
en `billing_discrepancies` (`kind = 'erased_customer'`, sin `run_id`, solo ids de Stripe y un motivo; visible en /admin/suscripciones/), la
suscripción viva se cancela y, si no se puede cancelar, el evento falla y se reintenta. Los reembolsos los decide una persona.

### Auditoría
`erase_account_finish` escribe **una** fila en `audit_log` (`account.erased`, `actor_kind = system`, `client_id`/`actor_id` nulos) solo con
recuentos, intentos y el identificador opaco de la solicitud: ni usuario, ni correo, ni NIF, ni importes. (Se usa `audit_log` y no
`admin_audit_log`: esta es para acciones del backoffice y exige un administrador; aquí no lo hay.) La exportación escribe `data.exported`
con el id del titular, que el borrado posterior desvincula.

**Lo que NO se desvincula** (a revisar en #38): `admin_audit_log` es de solo inserción y el borrado no la toca; sus columnas `target_id` y
`path` (y, si las lleva, `meta`) **conservan el identificador de la persona borrada** cuando un administrador consultó su ficha o sus
datos. No lleva correo ni datos fiscales de la persona, pero el id sigue siendo un identificador seudonimizado hasta que se decida plazo o
desvinculación.

## Decisiones pendientes de revisión jurídica (#38)
1. ¿Plazo de 6 años (Código de Comercio) para las facturas emitidas o solo 4 (LGT)? Y si es obligación nuestra (como proveedor del
   software/emisor) o solo de la persona titular.
2. ¿Conservar los datos del emisor (nombre, NIF) junto a las facturas, y el identificador anterior para la cadena VeriFactu?
3. ¿Basta el registro de actividad desvinculado, o debe borrarse? (Hoy no se puede sin una migración que relaje el solo-inserción.)
4. ¿Cancelación inmediata sin devolución del periodo no consumido es aceptable para consumidores (o procede devolver el prorrateo)?
5. Texto de información sobre conservación en la política de privacidad y en el registro de actividades de tratamiento.
6. Respuesta a solicitudes presenciales (Contacto, 30 días) mientras no esté todo en producción.

## Pendiente de seguridad (anotado, no hecho)
- Pedir reautenticación (contraseña o código) al **activar o quitar el segundo factor** en Ajustes → Seguridad, y al usar el **enlace por
  correo**: hoy quien tiene una sesión puede activar un TOTP sin volver a confirmar su identidad. La reautenticación del borrado ya no depende
  de ello (ignora los factores activados en la propia sesión), pero el resto de operaciones sensibles sí.

## Lo que no está verificado
- **Sesiones abiertas tras el bloqueo.** El SDK de administración de Supabase (`@supabase/auth-js` 2.119) solo ofrece `auth.admin.signOut(jwt, scope)`,
  que exige el JWT de la persona: **no existe un cierre global por id de usuario**. El `ban_duration` impide renovar la sesión, pero el token de
  acceso ya emitido sigue siendo válido para PostgREST/Storage hasta que caduque (1 hora por defecto) y, si la política del bucket solo
  comprueba la carpeta del `uid`, podría subir un archivo tras el borrado. No verificado contra un proyecto real. Mitigaciones posibles:
  reducir la caducidad del JWT, o una función SQL `security definer` que borre `auth.sessions` del usuario (no probada: PGlite no tiene ese
  esquema real).
- **Reautenticación sin probar con Supabase real:** que `amr` lleve `timestamp` en segundos y `factor.created_at` en `listFactors`/`getUser` es lo
  documentado, pero solo se ha probado con valores simulados.

Todo con simulaciones: PGlite para las funciones SQL y puertos simulados para Stripe, Storage y Auth. No se ha probado con un proyecto de
Supabase real (`auth.admin.updateUserById`/`deleteUser`, el listado de Storage ni el `ban_duration`), ni con Stripe real (`cancel` con
calendario), ni con sesión real de MFA/Google en navegador; la migración no está aplicada.
