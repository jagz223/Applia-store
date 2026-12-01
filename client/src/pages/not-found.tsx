import { Link } from "wouter";
import { ArrowUpRight } from "lucide-react";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { getPrimaryStoreVitrinaHref, usePrimaryStore } from "@/hooks/use-primary-store";

export default function NotFound() {
  useDocumentTitle("Página no encontrada");
  const { data: primaryStore } = usePrimaryStore();
  const tiendaHref = getPrimaryStoreVitrinaHref(primaryStore);

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center bg-[#F7F8FA] px-4 py-20 text-center text-[hsl(220,70%,16%)] dark:bg-background dark:text-foreground">
      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.28em] text-[hsl(0,72%,42%)]">Error 404</p>
      <h1 className="mt-4 font-display text-[clamp(2rem,7vw,4.5rem)] font-bold uppercase leading-[0.95] tracking-[-0.02em] text-[hsl(220,70%,18%)] dark:text-foreground">
        Página no encontrada
      </h1>
      <p className="mt-4 max-w-md text-sm text-neutral-500 dark:text-muted-foreground">
        El enlace puede estar mal escrito o la página ya no existe.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          href={tiendaHref}
          className="inline-flex items-center gap-2 bg-[hsl(220,70%,18%)] px-6 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-white transition-opacity hover:opacity-90 dark:bg-primary dark:text-primary-foreground"
        >
          Ir a la tienda
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
        <Link
          href="/"
          className="inline-flex items-center border border-[hsl(220,70%,18%)] px-6 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-[hsl(220,70%,18%)] transition-colors hover:bg-[hsl(220,70%,18%)]/5 dark:border-border dark:text-foreground"
        >
          Volver al inicio
        </Link>
      </div>
    </div>
  );
}
