import { SkeletonBlock, SkeletonCard } from "@/components/app/ui";

/** Esqueleto mientras carga cada pantalla del área privada (el menú y la cabecera ya están en el diseño). */
export default function Loading() {
  return (
    <div aria-busy="true" role="status" className="space-y-6">
      <span className="sr-only">Cargando…</span>
      <div className="space-y-3">
        <SkeletonBlock className="h-4 w-28" />
        <SkeletonBlock className="h-9 w-64 max-w-full" />
        <SkeletonBlock className="h-4 w-96 max-w-full" />
      </div>
      <SkeletonCard className="space-y-3">
        <SkeletonBlock className="h-5 w-56" />
        <SkeletonBlock className="h-4 w-full" />
        <SkeletonBlock className="h-4 w-4/5" />
      </SkeletonCard>
      <div className="grid gap-4 sm:grid-cols-2">
        <SkeletonCard className="space-y-3">
          <SkeletonBlock className="h-4 w-32" />
          <SkeletonBlock className="h-8 w-40" />
        </SkeletonCard>
        <SkeletonCard className="space-y-3">
          <SkeletonBlock className="h-4 w-32" />
          <SkeletonBlock className="h-8 w-40" />
        </SkeletonCard>
      </div>
    </div>
  );
}
