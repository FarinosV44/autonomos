import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { closeQuarterItems, CloseQuarterBlock } from "@/components/app/CloseQuarterBlock";
import { APP_NAV, isNavActive } from "@/components/app/nav-config";
import { Alert, DataTable, EmptyState, FilterBar, Pill, PremiumSelect, RouteTabs, LIBROS_TABS, formatMoney, type Column } from "@/components/app/ui";
import { filterInvoices, parseChoice, FILTROS } from "@/lib/invoice-filter";
import type { InvoiceRow } from "@/server/account";

const inv = (over: Partial<InvoiceRow>): InvoiceRow => ({
  id: "x", direction: "received", number: null, issue_date: "2026-05-01", counterparty_name: "Proveedor", concept: null,
  base_cents: 1000, vat_rate: 21, vat_cents: 210, withholding_cents: 0, total_cents: 1210, category: null,
  deductibility: "deductible", deductible_share: null, status: "confirmed", ...over,
});

describe("menú del área privada (una sola fuente)", () => {
  const active = (path: string) => APP_NAV.filter((n) => isNavActive(n, path)).map((n) => n.label);
  it("marca una sola entrada por ruta, incluidas las pestañas agrupadas", () => {
    expect(active("/app/")).toEqual(["Resumen"]);
    expect(active("/app/facturas/")).toEqual(["Ingresos y gastos"]);
    expect(active("/app/importar/")).toEqual(["Ingresos y gastos"]);
    expect(active("/app/libros")).toEqual(["Libros e informes"]);
    expect(active("/app/informes/")).toEqual(["Libros e informes"]);
    expect(active("/app/simulaciones/")).toEqual(["Libros e informes"]);
    expect(active("/app/suscripcion/")).toEqual(["Plan y suscripción"]);
    expect(active("/app/plan/cambiar/")).toEqual(["Plan y suscripción"]);
    expect(active("/app/ajustes/seguridad/")).toEqual(["Ajustes"]);
  });
  it("la entrada más concreta gana: emitir factura y certificado no encienden también su sección", () => {
    expect(active("/app/facturas/emitir/")).toEqual(["Emitir factura"]);
    expect(active("/app/facturas/emitir")).toEqual(["Emitir factura"]);
    expect(active("/app/facturas/123e4567-e89b-42d3-a456-426614174000/")).toEqual(["Ingresos y gastos"]);
    expect(active("/app/ajustes/verifactu/")).toEqual(["Certificado y VeriFactu"]);
    expect(active("/app/ajustes/")).toEqual(["Ajustes"]);
  });
  it("«IA e integraciones» no está en el menú y las rutas no se rompen", () => {
    expect(APP_NAV.map((n) => n.label)).toEqual(["Resumen", "Ingresos y gastos", "Emitir factura", "Impuestos", "Asistente", "Libros e informes", "Avisos", "Plan y suscripción", "Ajustes", "Certificado y VeriFactu"]);
    expect(APP_NAV.some((n) => n.href.includes("integraciones"))).toBe(false);
  });
});

describe("filtro de movimientos (?filtro=revisar)", () => {
  const rows = [
    inv({ id: "a", deductibility: "pending_review" }),
    inv({ id: "b", deductibility: "deductible", counterparty_name: "Café Ñandú" }),
    inv({ id: "c", direction: "issued", deductibility: "not_applicable" }),
    inv({ id: "d", deductibility: "not_deductible" }),
  ];
  it("«revisar» deja solo los gastos pendientes", () => {
    expect(filterInvoices(rows, { filtro: "revisar" }).map((r) => r.id)).toEqual(["a"]);
  });
  it("combina tipo, estado y búsqueda sin tildes ni mayúsculas", () => {
    expect(filterInvoices(rows, { tipo: "ingreso" }).map((r) => r.id)).toEqual(["c"]);
    expect(filterInvoices(rows, { filtro: "deducible" }).map((r) => r.id)).toEqual(["b"]);
    expect(filterInvoices(rows, { q: "CAFE NANDU" }).map((r) => r.id)).toEqual(["b"]);
    expect(filterInvoices(rows, {})).toHaveLength(4);
  });
  it("un valor desconocido de la URL se ignora", () => {
    expect(parseChoice("revisar", Object.keys(FILTROS) as (keyof typeof FILTROS)[])).toBe("revisar");
    expect(parseChoice("<script>", Object.keys(FILTROS) as (keyof typeof FILTROS)[])).toBeUndefined();
  });
});

describe("«Qué te falta para cerrar el trimestre»", () => {
  it("lista cada pendiente una vez, con su acción", () => {
    const items = closeQuarterItems({ quarterInvoiceCount: 0, pendingReview: 2, alertsAvailable: true, alertsConfigured: false });
    expect(items.map((i) => i.id)).toEqual(["revisar", "vacio", "avisos"]);
    expect(items[0].title).toBe("Tienes 2 gastos por revisar");
    expect(items[0].action.href).toBe("/app/facturas/?filtro=revisar");
    expect(closeQuarterItems({ quarterInvoiceCount: 3, pendingReview: 1, alertsAvailable: false, alertsConfigured: false })[0].title).toBe("Tienes 1 gasto por revisar");
  });
  it("sin pendientes, confirma que está al día", () => {
    const html = renderToStaticMarkup(createElement(CloseQuarterBlock, { quarter: 4, year: 2026, items: closeQuarterItems({ quarterInvoiceCount: 5, pendingReview: 0, alertsAvailable: true, alertsConfigured: true }) }));
    expect(html).toContain("Qué te falta para cerrar el trimestre");
    expect(html).toContain("Estás al día");
  });
});

describe("piezas del kit", () => {
  type Row = { id: string; name: string; amount: number };
  const cols: Column<Row>[] = [
    { key: "name", header: "Nombre", primary: true, cell: (r) => r.name },
    { key: "amount", header: "Importe", align: "right", cell: (r) => formatMoney(r.amount) },
  ];
  it("DataTable: tabla accesible con cabecera fija y tarjetas para móvil; importes con miles", () => {
    const html = renderToStaticMarkup(createElement(DataTable<Row>, { caption: "Movimientos", columns: cols, rows: [{ id: "1", name: "<b>x</b>", amount: 5560.8 }], rowKey: (r: Row) => r.id }));
    expect(html).toContain('role="region"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("<caption");
    expect(html).toContain('scope="col"');
    expect(html).toContain("sticky top-0");
    expect(html).toContain("md:hidden"); // tarjetas
    expect(html).toContain("5.560,80");
    expect(html).not.toContain("<b>x</b>");
  });
  it("DataTable: estado vacío", () => {
    const html = renderToStaticMarkup(createElement(DataTable<Row>, { caption: "Movimientos", columns: cols, rows: [], rowKey: (r: Row) => r.id, empty: createElement(EmptyState, { title: "Nada aquí" }) }));
    expect(html).toContain("Nada aquí");
    expect(html).not.toContain("<table");
  });
  it("PremiumSelect: combobox accesible con valor en un input oculto (sirve en formularios GET)", () => {
    const html = renderToStaticMarkup(createElement(PremiumSelect, { name: "tipo", label: "Tipo", defaultValue: "gasto", options: [{ value: "", label: "Todos" }, { value: "gasto", label: "Solo gastos" }] }));
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('<input type="hidden" name="tipo" value="gasto"');
    expect(html).toContain("Solo gastos");
    expect(html).not.toMatch(/<script|onclick=/i);
  });
  it("FilterBar: formulario GET con chips para quitar cada filtro", () => {
    const html = renderToStaticMarkup(createElement(FilterBar, { action: "/app/facturas/", label: "Filtrar", chips: [{ label: "Estado: Por revisar", removeHref: "/app/facturas/" }], resetHref: "/app/facturas/", children: createElement("span", null, "campos") }));
    expect(html).toContain('method="get"');
    expect(html).toContain('role="search"');
    expect(html).toContain('aria-label="Quitar el filtro Estado: Por revisar"');
    expect(html).toContain(`href="/app/facturas"`); // next/link normaliza la barra final fuera de Next
  });
  it("RouteTabs marca la pestaña actual; Pill y Alert llevan icono y texto", () => {
    const tabs = renderToStaticMarkup(createElement(RouteTabs, { label: "Libros", items: LIBROS_TABS, current: "informes" }));
    expect(tabs.match(/aria-current="page"/g)).toHaveLength(1);
    expect(renderToStaticMarkup(createElement(Pill, { tone: "warn", children: "Por revisar" }))).toContain("Por revisar");
    const alert = renderToStaticMarkup(createElement(Alert, { tone: "error", title: "Ojo", children: "texto" }));
    expect(alert).toContain('role="alert"');
    expect(alert).toContain("<svg");
  });
});
