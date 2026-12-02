import { PARAMETER_STATUS_LABEL } from "@/lib/annual-sheet";
import { getParams } from "@cuadra/tax-engine";
import { Alert } from "./ui/Alert";

/**
 * Avisos de ejercicio: (1) el ejercicio en curso aún no tiene parámetros en el motor, o (2) los tiene provisionales (2027:
 * se parte de los de 2026 hasta que se publique la cuota de autónomos, el SMI y el resto). Los avisos no se excluyen:
 * un ejercicio puede ser provisional y, a la vez, ser el último que conoce el motor.
 */
export function YearNotice({ fy, ignored }: { fy: { year: number; currentYear: number; unsupported: boolean; provisional?: boolean }; ignored: number }) {
  if (!fy.unsupported && !fy.provisional) return null;
  const previous = PARAMETER_STATUS_LABEL[getParams(Math.max(2025, fy.year - 1) as 2025 | 2026 | 2027).status];
  return (
    <div className="space-y-3">
      {fy.provisional && (
        <Alert tone="warn" title={`Parámetros de ${fy.year} pendientes de publicación`} testId="aviso-provisional">
          Las cifras de {fy.year} son provisionales: usan los parámetros vigentes de {fy.year - 1} (cuota de autónomos, SMI y otros valores del año aún no aprobados) y se recalcularán cuando se publiquen. Los modelos de {fy.year - 1} que aún tengas por presentar, como el 4T, usan los parámetros de {fy.year - 1} (estado: {previous.toLowerCase()}).
        </Alert>
      )}
      {fy.unsupported && (
        <Alert tone="warn" title={`El ejercicio ${fy.currentYear} aún no está disponible`}>
          Estás viendo el cierre de {fy.year}.
          {ignored > 0 && ` ${ignored === 1 ? "Tienes 1 factura" : `Tienes ${ignored} facturas`} de ${fy.currentYear} que se incluirán cuando publiquemos los parámetros de ese año.`}
        </Alert>
      )}
    </div>
  );
}
