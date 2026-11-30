import Link from "next/link";
import { upcomingDeadlines } from "@/lib/deadlines";
import { formatDate } from "@/lib/format";

/** Próximos plazos de un modelo, calculados con el calendario fiscal del motor. */
export function ModelDeadlines({ model }: { model: string }) {
  const list = upcomingDeadlines(model);
  return (
    <section>
      <h2>Plazos para presentar el modelo {model}</h2>
      {list.length > 0 ? (
        <div className="my-4 overflow-x-auto" tabIndex={0} role="region" aria-label={`Próximos plazos del modelo ${model}`}>
          <table className="w-full border-collapse text-left text-[0.95rem]" data-testid="model-deadlines">
            <caption className="mb-2 text-left text-sm text-tinta-3">Próximos plazos del modelo {model}</caption>
            <thead>
              <tr className="border-b border-linea">
                <th scope="col" className="py-2 pr-4 font-semibold">Periodo</th>
                <th scope="col" className="py-2 font-semibold">Último día</th>
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.key} className="border-b border-linea-suave">
                  <th scope="row" className="py-2 pr-4 font-normal">{d.period}</th>
                  <td className="py-2">
                    <time dateTime={d.date}>{formatDate(d.date)}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>El calendario oficial del próximo ejercicio aún no está publicado.</p>
      )}
      <p>
        Si el último día cae en sábado, domingo o festivo nacional, el plazo pasa al siguiente día hábil (ya aplicado arriba). Si domicilias el pago, el plazo termina unos días antes. Todos tus plazos, en el <Link href="/calendario-fiscal/">calendario fiscal</Link>.
      </p>
    </section>
  );
}
