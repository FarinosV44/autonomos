/** Aviso cuando el ejercicio en curso aún no tiene parámetros fiscales en el motor. */
export function YearNotice({ fy, ignored }: { fy: { year: number; currentYear: number; unsupported: boolean }; ignored: number }) {
  if (!fy.unsupported) return null;
  return (
    <p role="status" className="mt-4 rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">
      El ejercicio {fy.currentYear} aún no está disponible en Asesoría Fiscal Digital: estás viendo el cierre de {fy.year}.
      {ignored > 0 && ` ${ignored === 1 ? "Tienes 1 factura" : `Tienes ${ignored} facturas`} de ${fy.currentYear} que se incluirán cuando publiquemos los parámetros de ese año.`}
    </p>
  );
}
