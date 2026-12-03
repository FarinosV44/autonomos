/**
 * Qué se exporta (arts. 15 y 20 RGPD) y cómo se lee. Una sola lista: la usa la exportación y la comprueba la prueba contra el
 * esquema real (tests/unit/data-export-rls.test.ts), que falla si aparece una tabla con titular que no esté aquí ni en
 * EXPORT_EXCLUDED con su motivo.
 *
 * Reglas de lectura (todas las lee el CLIENTE DE SESIÓN del titular, así que RLS y el segundo factor aplican):
 *  - Siempre se filtra por la columna del titular (`ownerColumn`): un administrador o un profesional ve más filas por RLS
 *    (can_access_client), pero aquí nunca se piden. Además se descartan después las filas que no sean suyas.
 *  - Las tablas con secretos o con columnas internas listan sus columnas una a una (nunca `*`).
 */
export interface TableSpec {
  /** Nombre del archivo JSON (datos/<section>.json). */
  section: string;
  table: string;
  /** Lista de columnas o `*`. */
  columns: string;
  /** Columnas de `*` que NO se exportan (internas). */
  omit?: readonly string[];
  /** Columna que identifica al titular (o, con `parent`, a la fila padre). */
  ownerColumn: string;
  /** Filas hijas: se piden las que cuelgan de los ids de otra sección ya leída. */
  parent?: { section: string; column: string };
  order: string;
  title: string;
}

export const EXPORT_SPECS: readonly TableSpec[] = [
  { section: "perfil", table: "profiles", columns: "*", ownerColumn: "id", order: "id", title: "Tu perfil fiscal y datos de la cuenta" },
  { section: "facturas", table: "invoices", columns: "*", ownerColumn: "owner_id", order: "issue_date,id", title: "Facturas emitidas y recibidas (importes en céntimos)" },
  {
    section: "correcciones_facturas",
    table: "invoice_corrections",
    columns: "id,invoice_id,field,old_value,new_value,source,changed_at",
    ownerColumn: "invoice_id",
    parent: { section: "facturas", column: "id" },
    order: "id",
    title: "Historial de correcciones de tus facturas",
  },
  { section: "documentos", table: "documents", columns: "*", omit: ["lease_token"], ownerColumn: "owner_id", order: "created_at,id", title: "Documentos subidos: datos y lectura (los archivos van en documentos/)" },
  { section: "simulaciones", table: "simulations", columns: "*", ownerColumn: "owner_id", order: "created_at,id", title: "Simulaciones guardadas" },
  { section: "alertas_plazo", table: "deadline_alerts", columns: "*", ownerColumn: "owner_id", order: "model", title: "Alertas por plazo de modelos" },
  { section: "recordatorios", table: "reminders", columns: "*", ownerColumn: "owner_id", order: "due_date,id", title: "Recordatorios" },
  { section: "presentaciones", table: "tax_filings", columns: "*", omit: ["reviewed_by"], ownerColumn: "owner_id", order: "fiscal_year,model,period", title: "Presentaciones y borradores de modelos" },
  { section: "reglas_clasificacion", table: "document_rules", columns: "*", ownerColumn: "owner_id", order: "issuer_tax_id", title: "Reglas de clasificación por proveedor" },
  { section: "asistente_conversaciones", table: "assistant_conversations", columns: "*", ownerColumn: "owner_id", order: "created_at,id", title: "Conversaciones con el asistente" },
  { section: "asistente_mensajes", table: "assistant_messages", columns: "*", ownerColumn: "owner_id", order: "conversation_id,id", title: "Mensajes del asistente" },
  { section: "bienes_amortizables", table: "fixed_assets", columns: "*", ownerColumn: "owner_id", order: "in_service_date,id", title: "Bienes de inversión y su amortización" },
  { section: "extractos_bancarios", table: "bank_statements", columns: "*", ownerColumn: "owner_id", order: "created_at,id", title: "Extractos bancarios que has subido (solo una etiqueta de la cuenta)" },
  {
    section: "movimientos_bancarios",
    table: "bank_movements",
    columns: "*",
    omit: ["movement_hash"],
    ownerColumn: "owner_id",
    order: "value_date,id",
    title: "Movimientos de tus extractos y con qué factura se han casado (importes en céntimos; abono positivo, cargo negativo)",
  },
  { section: "registros_verifactu", table: "verifactu_records", columns: "*", ownerColumn: "owner_id", order: "issuer_nif,chain_seq", title: "Registros de facturación VERI*FACTU (huella, encadenamiento, XML y estado de remisión)" },
  { section: "cadenas_verifactu", table: "verifactu_chains", columns: "*", ownerColumn: "owner_id", order: "issuer_nif", title: "Último eslabón de tu cadena de registros VERI*FACTU" },
  {
    section: "certificado_verifactu",
    table: "verifactu_certificates",
    // Solo metadatos: la clave y el certificado cifrados no se exportan (ni el titular tiene permiso de lectura sobre ellos).
    columns: "owner_id,nif,kind,holder_name,issuer_name,fingerprint_sha256,not_before,not_after,created_at,updated_at",
    ownerColumn: "owner_id",
    order: "owner_id",
    title: "Datos de tu certificado electrónico para VERI*FACTU (sin la clave)",
  },
  { section: "numeracion_facturas", table: "invoice_number_sequences", columns: "*", ownerColumn: "owner_id", order: "series,year", title: "Último número reservado por serie y año" },
  { section: "saldos", table: "account_balances", columns: "*", ownerColumn: "owner_id", order: "balance_date", title: "Saldos de cuenta indicados por ti" },
  { section: "uso_mensual", table: "usage_counters", columns: "*", ownerColumn: "user_id", order: "period,metric", title: "Uso por mes (lecturas, mensajes, llamadas)" },
  {
    section: "suscripcion",
    table: "subscriptions",
    columns: "user_id,plan,status,stripe_customer_id,stripe_subscription_id,current_period_end,cancel_at_period_end,billing_interval,pending_plan,pending_interval,pending_change_at,updated_at",
    ownerColumn: "user_id",
    order: "updated_at",
    title: "Tu plan y suscripción (los identificadores de Stripe son los de TU cliente y TU suscripción)",
  },
  {
    section: "excepciones_plan",
    table: "user_plan_overrides",
    columns: "user_id,plan_override,limits,founder,locked_monthly_cents,locked_yearly_cents,expires_at",
    ownerColumn: "user_id",
    order: "user_id",
    title: "Condiciones de plan acordadas contigo (sin notas internas)",
  },
  {
    section: "compras_paquetes",
    table: "addon_purchases",
    columns: "id,user_id,pack_id,metric,quantity,remaining,purchased_at,expires_at,status",
    ownerColumn: "user_id",
    order: "purchased_at,id",
    title: "Paquetes adicionales comprados",
  },
  { section: "encargos", table: "cases", columns: "id,client_id,service_id,title,status,quoted_amount,engagement_signed_at,created_at,updated_at", ownerColumn: "client_id", order: "created_at,id", title: "Consultas y encargos" },
  {
    section: "encargos_mensajes",
    table: "case_messages",
    columns: "id,case_id,author_id,body,created_at",
    ownerColumn: "case_id",
    parent: { section: "encargos", column: "id" },
    order: "created_at,id",
    title: "Mensajes de tus consultas (el autor se indica como «titular» o «equipo»)",
  },
  {
    section: "conexiones_ia",
    table: "ai_connections",
    columns: "id,user_id,client_id,client_name,scopes,created_at,last_used_at,revoked_at",
    ownerColumn: "user_id",
    order: "created_at,id",
    title: "Aplicaciones de IA conectadas a tu cuenta",
  },
  {
    section: "claves_api",
    table: "api_keys",
    columns: "id,user_id,name,prefix,scopes,environment,created_at,last_used_at,revoked_at",
    ownerColumn: "user_id",
    order: "created_at,id",
    title: "Claves de API (solo el prefijo visible; el secreto nunca se guarda)",
  },
  {
    section: "correos_enviados",
    table: "email_log",
    // Sin la clave interna de idempotencia (lleva ids de sesión). Nunca se guardan destinatario, asunto ni contenido.
    columns: "id,user_id,kind,status,attempts,provider_id,created_at,sent_at",
    ownerColumn: "user_id",
    order: "created_at,id",
    title: "Correos de servicio y seguridad que te hemos enviado (tipo, fecha, estado e id del envío; sin el contenido)",
  },
  {
    section: "registro_actividad",
    table: "audit_log",
    columns: "id,client_id,at,actor_kind,action,subject_table,subject_id,meta",
    ownerColumn: "client_id",
    order: "id",
    title: "Registro de actividad de tu cuenta",
  },
];

/**
 * Tablas con titular que NO se exportan, con el motivo. La prueba contra el esquema exige que toda tabla con clave foránea a
 * perfiles o usuarios esté en EXPORT_SPECS o aquí.
 */
export const EXPORT_EXCLUDED: Readonly<Record<string, string>> = {
  assistant_usage: "Consumo técnico de tokens sin contenido; sin lectura para el titular y sin datos personales.",
  document_usage: "Consumo técnico (tokens y coste) por llamada al modelo; sin contenido ni lectura para el titular.",
  billing_discrepancies: "Registro interno de conciliación con Stripe; no es un dato del titular.",
  staff: "Cuenta del equipo: no se gestiona con este flujo.",
  admin_backup_attempts: "Intentos de la contraseña de emergencia del personal (cuentas del equipo, que no usan este flujo); se purgan al día.",
};

export const EXPORT_ROW_LIMIT = 20_000;
export const EXPORT_PAGE_SIZE = 1_000;
