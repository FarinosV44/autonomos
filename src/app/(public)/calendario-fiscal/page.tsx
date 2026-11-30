import type { Metadata } from "next";
import { TaxCalendar } from "@/components/tools/TaxCalendar";

export const metadata: Metadata = {
  title: "Calendario fiscal 2026 para autónomos: plazos de cada modelo",
  description: "Calendario fiscal del contribuyente 2026 personalizado: fechas del 303, 130, 111, 115, 390, 190, 347 y la renta. Descárgalo para tu agenda.",
  alternates: { canonical: "/calendario-fiscal/" },
};

export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-4xl font-[750] sm:text-5xl">Calendario fiscal personalizado</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">
        Marca lo que aplica a tu actividad y verás solo los plazos que te tocan, con una explicación de cada modelo. Descárgalo y te aparecerán en el móvil.
      </p>
      <div className="mt-10">
        <TaxCalendar />
      </div>
    </div>
  );
}
