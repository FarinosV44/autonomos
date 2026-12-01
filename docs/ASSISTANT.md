# Asistente fiscal (F8)

Asistente con IA en `/app/asistente/` (área privada, CSP estricta, sesión y MFA comprobados en servidor). Responde dudas
fiscales de autónomos y pymes en España, calcula SIEMPRE con el motor (`packages/tax-engine`), cita fuentes (BOE, AEAT,
Seguridad Social y nuestras páginas) y pasa la consulta a un asesor cuando el usuario lo pide.

## Variables de entorno

| Variable | Obligatoria | Uso |
|---|---|---|
| `ANTHROPIC_API_KEY` | Sí | Clave del API de Anthropic. Sin ella el asistente muestra «no disponible» y el resto de la app funciona. Nunca se registra ni se devuelve. |
| `ASSISTANT_ENABLED` | Sí | Hay que ponerla EXPRESAMENTE a `true` para encenderlo. Sin la variable o con cualquier otro valor queda apagado aunque exista la clave. |
| `SUPABASE_SERVICE_ROLE_KEY` | Sí (ya existe) | Las altas de conversaciones, mensajes, consumo y cupo van con service_role tras comprobar la sesión. Sin ella: «no disponible». |
| `ASSISTANT_DEFAULT_MONTHLY_MESSAGES` | No | Cupo por usuario y mes con los cobros cerrados (por defecto 30). |
| `RATE_LIMIT_ASSISTANT_PER_MIN` | No | Mensajes por minuto y usuario (por defecto 6, en memoria por proceso). |

**Dependencia:** `@anthropic-ai/sdk` (añadida a `package.json`, ^1.15.0). Falta ejecutar `npm install` en el repositorio
principal (actualiza `package-lock.json`). El SDK se carga en tiempo de ejecución (`src/server/assistant/client.ts`, import
no analizado por webpack): con `next start` se resuelve desde `node_modules`. Si algún día se despliega con
`output: "standalone"`, hay que incluir el paquete en el trazado (`outputFileTracingIncludes`).

## Modelo, esfuerzo y caché (decisiones)

- **Modelo:** `claude-opus-5-5` en una sola constante (`ASSISTANT_MODEL`, `src/server/assistant/config.ts`). Razonamiento
  siempre activo en este modelo: no se envía `thinking` (ni `disabled` ni `budget_tokens`, ambos dan 400).
- **Esfuerzo por CONVERSACIÓN** (`output_config.effort`, explícito): se elige con el primer mensaje (`pickEffort`,
  heurística sin coste: `medium` si pide cifras, plazos, datos propios o un asesor; `low` si es conceptual), se guarda en
  `assistant_conversations.effort` y no cambia después, ni entre turnos ni dentro del bucle de herramientas. Motivo:
  cambiar el esfuerzo de nivel superior entre peticiones invalida toda o parte de la caché del historial.
  Alternativa documentada y descartada por ahora: el esfuerzo por mensaje (mensaje `system` vacío con
  `output_config.effort` y la beta `mid-conversation-output-config-2026-07-01`, admitida por `claude-opus-5-5`), que
  conserva la caché. Se descarta mientras no se pruebe contra el API real: añade otra beta junto a la de respaldo, no está
  claro que la admitan los modelos de la cadena de respaldo (`fallbacks: "default"`) y, si fallara, el asistente entero
  daría 400. Coste de la decisión: una conversación que empieza conceptual sigue en `low` aunque luego pida cálculos (las
  herramientas funcionan igual; solo razona menos).
- **max_tokens:** 16.000 con cualquier esfuerzo; el razonamiento cuenta dentro. Siempre con streaming, así que no aplica
  la comprobación de 10 minutos que el SDK hace a las peticiones sin streaming. Es un tope, no un objetivo: solo se factura
  lo generado. Como mucho 5 llamadas por turno.
- **Sin `tool_choice` forzado** (400 en este modelo). Herramientas con `strict: true` y todos los objetos con
  `additionalProperties: false`; además, cada entrada se valida con zod antes de ejecutar.
- **Sin `eager_input_streaming`:** las entradas de herramientas son pequeñas; se deja la validación en servidor del API.
- **Respaldo ante rechazos:** endpoint beta con `betas: ["server-side-fallback-2026-07-01"]` y `fallbacks: "default"`.
  Si toda la cadena rechaza (`stop_reason: "refusal"`), se descarta lo parcial y se responde en español sin ejecutar
  herramientas. Tras un respaldo a mitad de respuesta, el bucle devuelve el contenido según la documentación (antes del
  último bloque `fallback` solo el texto) y solo ejecuta los `tool_use` de ese mismo contenido (los anteriores al último
  `fallback` se descartan). El respaldo se detecta por el bloque `fallback` o por un intento `fallback_message` en
  `usage.iterations`. El consumo suma `usage.iterations` (un elemento por intento).
- **Caché de prompts** (prefijo exacto): `tools` (congeladas, por nombre) → `system` congelado con `cache_control` →
  mensajes. Nada variable antes de ese punto. El contexto de la cuenta (fecha, tipo de cliente, comunidad, régimen…)
  va como mensaje `system` justo después de la primera pregunta de la ventana, y la caché automática (`cache_control` de
  nivel superior) cubre el final de la conversación. El historial se reenvía como texto, siempre igual, así que cada turno
  relee de caché el anterior. Al deslizarse la ventana (más de 12 mensajes) o al cambiar de día se pierde esa parte.
- **Historial:** últimos 12 mensajes y 24.000 caracteres como mucho; mensajes del usuario de hasta 4.000 caracteres.

## Coste estimado por mensaje

Precios de `claude-opus-5-5` (documentación local del SDK, consultada el 2026-12-01; **confirmar en la página de precios
de Anthropic**): 4 $/MTok entrada, 20 $/MTok salida, lectura de caché 0,20 $/MTok, escritura de caché (5 min) 5 $/MTok.

Prefijo fijo (system + 5 herramientas con el catálogo de calculadoras): unos 25.000 caracteres, **~7.500 tokens**.

| Caso | Cálculo aproximado | Coste |
|---|---|---|
| Duda conceptual (`low`), caché caliente | 7,5 k leídos (0,0015 $) + ~1,5 k sin caché (0,006 $) + ~600 de salida (0,012 $) | **≈ 0,02 $** |
| Con una herramienta (`medium`, 2 llamadas), caché caliente | 2 × prefijo (0,003 $) + resultados ~2 k (0,008 $) + ~1.500 de salida (0,03 $) | **≈ 0,04 $** |
| Primera petición tras 5 min sin tráfico | + escritura del prefijo 7,5 k × 5 $/MTok | **+ 0,04 $** |

Con el cupo prudente (30 mensajes al mes), el peor caso ronda 1,5 $ por usuario y mes. Recomendado: fijar además un
límite de gasto del workspace en la consola de Anthropic. Cada respuesta deja una fila en `assistant_usage` (tokens de
entrada, lectura y escritura de caché, salida, modelo, esfuerzo, llamadas, respaldo y estado; sin contenido) para medir el
coste real y la tasa de aciertos de caché.

## Herramientas (todas en servidor)

| Herramienta | Qué hace |
|---|---|
| `calcular` | Ejecuta cualquier calculadora del registro `CALCULATORS` del motor, con la entrada validada por su esquema zod. Devuelve resultado, desglose, hipótesis, limitaciones, fuentes y versión del motor. El modelo no hace cuentas. |
| `buscar_contenido` | Búsqueda léxica sobre nuestras calculadoras, modelos, guías y glosario (el mismo Markdown de `/llms-full.txt`): título, URL y extracto. |
| `mis_datos` | Cifras agregadas del usuario de la sesión con `summarize()` (las del panel), sin nombres, NIF ni facturas sueltas. Cliente de sesión: RLS. |
| `calendario` | Próximos plazos del perfil del usuario (`relevantDeadlines`, calendario del motor). |
| `hablar_con_asesor` | Abre un expediente (`cases` + `case_messages`, servicio `asistente-fiscal`) con un resumen, solo si el usuario lo pide o acepta. Como mucho 3 al día por usuario. |

Las fuentes oficiales de los cálculos se muestran siempre bajo la respuesta; nuestras páginas, solo si la respuesta las cita.

## Límites y seguridad

- `POST /api/asistente`: sesión y segundo factor (401) → mismo origen y JSON (403) → disponibilidad (503) → plan (403,
  `src/server/billing/features.ts`, función `asistente`, desde el plan Gratis) → política de privacidad aceptada y aviso
  del asistente reconocido, ambos leídos del perfil en servidor (403) → límite por minuto (429) → cuerpo zod (400) →
  conversación propia (404) → cupo mensual atómico (429).
- Cupo: `assistant_consume_message` (solo service_role) sobre `usage_counters`. Con `PRICING_APPROVED` se usa
  `limits.assistantMessagesPerMonth` del plan (Gratis: 10); con los cobros cerrados, 30. El mensaje vuelve al cupo SOLO
  si el API falla antes de facturar nada (ninguna llamada llegó a `message_start`) y el usuario no ha cancelado. Si la
  respuesta se corta (error o cancelación), se registra en `assistant_usage` lo ya facturado (llamadas y tokens, también
  los parciales del streaming) con `stop_reason` (`aborted`, `http_NNN` o `network`) y el texto recibido se guarda como
  respuesta truncada. Un texto final vacío nunca crea una fila vacía: se responde con un aviso y queda como error.
- Expedientes: como mucho 3 por cliente en 24 horas por CUALQUIER camino (disparador `cases_client_daily_limit` con
  bloqueo por cliente, migración 20261201000700). El asistente los abre con `open_client_case` (expediente y primer
  mensaje en una transacción, con la sesión del usuario: RLS, segundo factor y GRANT por columna).
- Inyección de instrucciones: el prompt trata el texto del usuario, el contexto y los resultados de herramientas como datos;
  las herramientas solo leen datos del usuario de la sesión y la única escritura (expediente) está acotada.
- El usuario no puede escribir mensajes «del asistente» ni fuentes: solo lee y borra; las altas son del servidor. Las URL
  de las fuentes se sanean al guardar, al leer y al pintar (solo https o rutas del sitio). El texto se pinta sin HTML.

## Datos y privacidad (RGPD)

Flujo: navegador → `/api/asistente` (Next, servidor) → Anthropic (EE. UU.) → respuesta en streaming → Supabase.

- Se envía a Anthropic: el texto de la conversación (últimos 12 mensajes) con DNI/NIE/NIF, IBAN, correos y teléfonos
  ocultados antes de salir (`src/lib/assistant/redact.ts`), un contexto mínimo del perfil (fecha, tipo de cliente,
  comunidad, régimen de IRPF, trabajadores, local, operaciones UE, tarifa plana, año de inicio) y los resultados de las
  herramientas (cifras agregadas). Nunca el nombre, el NIF ni el correo de la cuenta.
- Se guarda en Supabase (RLS por titular, MFA restrictivo): conversaciones y mensajes (ya ocultados) hasta que el usuario
  los borre (botón «Borrar») o borre su cuenta; `assistant_usage` sin contenido, que queda anónimo al borrar la cuenta.
- Aviso de primera capa en la pantalla antes del primer uso (Anthropic como encargado, sin entrenamiento, no pegar DNI ni
  IBAN, conservación y borrado). El reconocimiento se guarda en SERVIDOR (`profiles.assistant_notice_accepted_at`, solo
  con `accept_assistant_notice()`, sesión aal2 si hay segundo factor) y el API lo exige en cada mensaje.
- Ocultación (`redact.ts`): DNI/NIE (letra pegada, con guion o, si va separada por un espacio, solo con la letra de
  control correcta), NIF de entidad en mayúsculas o minúsculas, IBAN español con cualquier agrupación y extranjero, cuentas
  de 20 a 24 cifras con cualquier agrupación, correos y teléfonos con +34/0034 y separadores (espacio, punto, guion).
  Importes, fechas y años no se tocan (pruebas en `tests/unit/assistant-redact.test.ts`). Falso positivo conocido: una
  lista de cinco años seguidos separados por espacios se oculta como cuenta.

**Pendiente del titular (no se ha tocado el fondo de los textos legales; hay un TODO en `src/app/(public)/legal/[doc]/page.tsx`):**

1. Añadir a la política de privacidad a **Anthropic** como encargado del tratamiento, la **transferencia internacional**
   a EE. UU. y su garantía (cláusulas contractuales tipo o Marco de Privacidad de Datos), y firmar o aceptar su DPA.
2. Confirmar el plazo de conservación de Anthropic para el API (no verificado aquí) y fijar el de las conversaciones
   (hoy: hasta que el usuario las borre). Valorar un borrado automático (p. ej. 12 meses).
3. Organizar quién atiende los expedientes que abre el asistente: el backoffice aún no lista `cases`.

## Pendiente o no verificado

- Sin llamadas reales al API: todo se ha probado con un cliente simulado. Tras instalar el SDK y poner la clave, probar a
  mano una pregunta conceptual, una con cálculo y la derivación, y comprobar en `assistant_usage` que el segundo mensaje
  de una conversación tiene `cache_read_input_tokens > 0`.
- Forma exacta en el SDK 1.15 de `fallbacks: "default"`, del mensaje `role: "system"` intermedio y de la caché automática
  en `beta.messages.stream`: tomada de la documentación del SDK, no probada contra el API.
