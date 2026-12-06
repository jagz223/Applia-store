import { Link } from "wouter";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import {
  getPrimaryStoreVitrinaCategoryHref,
  getPrimaryStoreVitrinaHref,
  usePrimaryStore,
} from "@/hooks/use-primary-store";
import {
  CELOSIAS_BRAND_NAME,
  CELOSIAS_HOME_CATEGORIES,
  CELOSIAS_TAGLINE,
  } from "@/lib/celosias-brand";
import { cn } from "@/lib/utils";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { SiteFooterLinks } from "@/components/SiteFooterLinks";

// "Lavaplatos" usa la foto de Griferías (fregadero de cocina) y enlaza a esa categoría.
const HERO_TILES = [
  { category: "Perfiles", label: "Perfiles" },
  { category: "Lavamanos", label: "Lavamanos" },
  { category: "Griferías", label: "Lavaplatos" },
].map((t) => ({
  ...t,
  image: CELOSIAS_HOME_CATEGORIES.find((c) => c.name === t.category)!.image,
}));

export default function HomePage() {
  useDocumentTitle(null);
  const { data: primaryStore } = usePrimaryStore();
  const tiendaHref = getPrimaryStoreVitrinaHref(primaryStore);
  const reduceMotion = useReducedMotion();

  const fadeUp = (delay = 0) =>
    reduceMotion
      ? undefined
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] },
        };

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-white text-neutral-900 dark:bg-background dark:text-foreground">
      <section className="flex min-h-[calc(100svh-3.75rem)] items-center overflow-hidden bg-[hsl(36,30%,96%)] dark:bg-background">
        <motion.div
          {...fadeUp(0)}
          className="mx-auto flex w-full max-w-[88rem] flex-col items-center px-5 pb-16 pt-10 text-center sm:px-8 sm:pt-14 lg:px-10 lg:pb-24"
        >
          <h1
            className="max-w-4xl text-[clamp(2.6rem,6vw,5.25rem)] font-medium leading-[1.02] tracking-[-0.01em] text-[hsl(220,45%,18%)] dark:text-foreground"
            style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}
          >
            Superficies con <em className="font-medium italic text-[hsl(0,60%,42%)]">carácter</em>,
            <br className="hidden sm:block" /> para obras que perduran
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-neutral-600 dark:text-muted-foreground">
            {CELOSIAS_TAGLINE}: calidad, variedad y entrega oportuna para obra y acabados.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              href={tiendaHref}
              className="inline-flex items-center gap-2 rounded-full bg-[hsl(220,45%,18%)] px-7 py-3.5 text-sm font-medium text-white transition-colors hover:bg-[hsl(0,60%,42%)]"
            >
              Ver catálogo
              <ArrowUpRight className="h-4 w-4" />
            </Link>
            <Link
              href="/acerca-de"
              className="inline-flex items-center rounded-full border border-[hsl(220,45%,18%)]/20 px-7 py-3.5 text-sm font-medium text-[hsl(220,45%,18%)] transition-colors hover:border-[hsl(220,45%,18%)] dark:text-foreground"
            >
              Acerca de nosotros
            </Link>
          </div>

          <ul className="mt-14 grid w-full grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:grid-cols-7 lg:gap-x-5">
            {CELOSIAS_HOME_CATEGORIES.map((cat, i) => (
              <li key={cat.name} className={i % 2 === 1 ? "lg:mt-12" : ""}>
                <Link
                  href={getPrimaryStoreVitrinaCategoryHref(primaryStore, cat.name)}
                  className="group block"
                >
                  <span className="block aspect-[3/4] overflow-hidden rounded-t-[999px] rounded-b-2xl bg-neutral-200">
                    <img
                      src={cat.image}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    />
                  </span>
                  <span
                    className="mt-3 block text-xl text-[hsl(220,45%,18%)] dark:text-foreground"
                    style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}
                  >
                    {cat.name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </motion.div>
      </section>

      <footer className="mt-auto border-t border-neutral-200 bg-neutral-50 px-4 py-12 text-center dark:border-border dark:bg-card/40">
        <p className="font-display text-sm font-semibold uppercase tracking-[0.18em] text-[hsl(220,70%,22%)] dark:text-foreground sm:text-base">
          Barquisimeto · desde 1996
        </p>
        <p className="mt-2 text-sm text-neutral-500 dark:text-muted-foreground">
          Cerámicas, porcelanatos y sanitarios · {CELOSIAS_BRAND_NAME}
        </p>
        <SiteFooterLinks className="mt-6" />
      </footer>
    </div>
  );
}
