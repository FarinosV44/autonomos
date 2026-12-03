import "server-only";
import type { AeatEnvironment, SistemaInformatico } from "@/lib/verifactu";

/**
 * Datos del sistema informático y de su productor (bloque SistemaInformatico de cada registro). Vienen del entorno y NO tienen
 * valores por defecto inventados: sin ellos no se genera ningún registro (sif_not_configured). Los indicadores de uso son los
 * previstos para este servicio (solo VERI*FACTU, varios obligados); quedan pendientes de la declaración responsable (fase 3).
 *
 *   VERIFACTU_PRODUCER_NAME       razón social del productor (≤ 120)
 *   VERIFACTU_PRODUCER_NIF        NIF del productor (9 caracteres)
 *   VERIFACTU_SYSTEM_NAME         nombre del sistema (≤ 30)
 *   VERIFACTU_SYSTEM_ID           identificador del sistema (2 caracteres: A-Z sin Ñ o 0-9)
 *   VERIFACTU_SYSTEM_VERSION      versión (≤ 50)
 *   VERIFACTU_INSTALLATION_NUMBER número de instalación (≤ 100)
 *   VERIFACTU_ENV                 «production» para la URL de producción del QR; cualquier otro valor, preproducción
 */
export function sifFromEnv(env: NodeJS.ProcessEnv = process.env): SistemaInformatico | null {
  const v = {
    NombreRazon: env.VERIFACTU_PRODUCER_NAME?.trim(),
    NIF: env.VERIFACTU_PRODUCER_NIF?.trim(),
    NombreSistemaInformatico: env.VERIFACTU_SYSTEM_NAME?.trim(),
    IdSistemaInformatico: env.VERIFACTU_SYSTEM_ID?.trim(),
    Version: env.VERIFACTU_SYSTEM_VERSION?.trim(),
    NumeroInstalacion: env.VERIFACTU_INSTALLATION_NUMBER?.trim(),
  };
  if (Object.values(v).some((x) => !x)) return null;
  return {
    NombreRazon: v.NombreRazon!,
    NIF: v.NIF!,
    NombreSistemaInformatico: v.NombreSistemaInformatico!,
    IdSistemaInformatico: v.IdSistemaInformatico!,
    Version: v.Version!,
    NumeroInstalacion: v.NumeroInstalacion!,
    TipoUsoPosibleSoloVerifactu: "S",
    TipoUsoPosibleMultiOT: "S",
    IndicadorMultiplesOT: "S",
  };
}

export function aeatEnvironmentFromEnv(env: NodeJS.ProcessEnv = process.env): AeatEnvironment {
  return env.VERIFACTU_ENV === "production" ? "production" : "preproduction";
}
