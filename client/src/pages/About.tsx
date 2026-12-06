import { Link } from "wouter";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { getPrimaryStoreVitrinaHref, usePrimaryStore } from "@/hooks/use-primary-store";
import {
  CELOSIAS_ABOUT_IMAGES,
  CELOSIAS_BRAND_NAME,
  CELOSIAS_HISTORY,
  CELOSIAS_MISSION,
  CELOSIAS_VALUES,
  CELOSIAS_VISION,
} from "@/lib/celosias-brand";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { SiteFooterLinks } from "@/components/SiteFooterLinks";

const serif = { fontFamily: "'Cormorant Garamond', Georgia, serif" } as const;
const navy = "text-[hsl(220,45%,18%)] dark:text-foreground";
const eyebrow = "text-[0.7rem] font-medium uppercase tracking-[0.35em] text-[hsl(0,60%,42%)]";
const wrap = "mx-auto w-full max-w-[88rem] px-5 sm:px-8 lg:px-10";

const STATS = [
  { value: "1996", label: "Año de fundación en Barquisimeto" },
  { value: "+1.000", label: "Clientes a nivel nacional" },
  { value: "Flota propia", label: "Entrega oportuna a distribuidores y clientes finales" },
];

const GALLERY = [
  CELOSIAS_ABOUT_IMAGES.detail,
  CELOSIAS_ABOUT_IMAGES.space,
  CELOSIAS_ABOUT_IMAGES.bathroom,
  CELOSIAS_ABOUT_IMAGES.craft,
];

export default function AboutPage() {
  useDocumentTitle("Acerca de nosotros");
  const { data: primaryStore } = usePrimaryStore();
  const tiendaHref = getPrimaryStoreVitrinaHref(primaryStore);
  const reduceMotion = useReducedMotion();

  const fade = (delay = 0) =>
    reduceMotion
      ? undefined
      : {
          initial: { opacity: 0, y: 20 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] },
        };

  const reveal = reduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 24 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true, margin: "-60px" },
        transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const },
      };

  const historyParagraphs = CELOSIAS_HISTORY.body.split("\n\n");

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden bg-[hsl(36,30%,96%)] dark:bg-background">
      {/* Cabecera */}
      <section className={`${wrap} pb-4 pt-14 text-center sm:pt-20`}>
        <motion.p {...fade(0)} className={eyebrow}>
          Acerca de nosotros
        </motion.p>
        <motion.h1
          {...fade(0.05)}
          className={`mx-auto mt-5 max-w-4xl text-[clamp(2.6rem,6vw,5.25rem)] font-medium leading-[1.02] tracking-[-0.01em] ${navy}`}
          style={serif}
        >
          Descubre nuestro <em className="italic text-[hsl(0,60%,42%)]">camino</em>
        </motion.h1>
      </section>

      {/* Historia */}
      <section className={`${wrap} grid items-center gap-12 py-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20 lg:py-24`}>
        <motion.div {...reveal}>
          <img
            src={CELOSIAS_ABOUT_IMAGES.texture}
            alt="Baño con acabados en porcelanato"
            className="aspect-[4/5] w-full rounded-t-[999px] rounded-b-3xl object-cover"
            decoding="async"
            fetchPriority="high"
          />
        </motion.div>

        <motion.div {...reveal}>
          <p className={eyebrow}>Desde 1996</p>
          <h2
            className={`mt-4 text-[clamp(2.2rem,4vw,3.5rem)] font-medium leading-[1.05] ${navy}`}
            style={serif}
          >
            Redefiniendo la excelencia
          </h2>
          <div className="mt-6 space-y-4 text-[0.95rem] leading-relaxed text-neutral-600 dark:text-muted-foreground">
            {historyParagraphs.map((p) => (
              <p key={p.slice(0, 24)}>{p}</p>
            ))}
          </div>

          <dl className="mt-10 grid gap-6 border-t border-[hsl(220,45%,18%)]/15 pt-8 sm:grid-cols-3">
            {STATS.map((s) => (
              <div key={s.value}>
                <dt className={`text-3xl font-medium ${navy}`} style={serif}>
                  {s.value}
                </dt>
                <dd className="mt-1 text-xs leading-relaxed text-neutral-500 dark:text-muted-foreground">
                  {s.label}
                </dd>
              </div>
            ))}
          </dl>
        </motion.div>
      </section>

      {/* Especialistas en acabados */}
      <section className="bg-white py-16 dark:bg-card/40 lg:py-24">
        <div className={`${wrap} grid gap-12 lg:grid-cols-[0.7fr_1.3fr] lg:gap-16`}>
          <motion.div {...reveal} className="self-center">
            <p className={eyebrow}>Nuestro trabajo</p>
            <h2
              className={`mt-4 text-[clamp(2.2rem,4vw,3.5rem)] font-medium leading-[1.05] ${navy}`}
              style={serif}
            >
              Especialistas en <em className="italic text-[hsl(0,60%,42%)]">acabados</em>
            </h2>
            <p className="mt-5 max-w-md text-[0.95rem] leading-relaxed text-neutral-600 dark:text-muted-foreground">
              {CELOSIAS_MISSION.body}
            </p>
            <Link
              href={tiendaHref}
              className="mt-8 inline-flex items-center gap-2 rounded-full bg-[hsl(220,45%,18%)] px-7 py-3.5 text-sm font-medium text-white transition-colors hover:bg-[hsl(0,60%,42%)]"
            >
              Explorar más
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </motion.div>

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            {GALLERY.map((src, i) => (
              <motion.li
                key={src}
                {...reveal}
                className={i % 2 === 1 ? "sm:mt-12" : ""}
              >
                <img
                  src={src}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="aspect-[3/4] w-full rounded-t-[999px] rounded-b-2xl object-cover"
                />
              </motion.li>
            ))}
          </ul>
        </div>
      </section>

      {/* Misión / Visión / Valores */}
      <section className={`${wrap} grid gap-12 py-16 md:grid-cols-3 md:gap-10 lg:py-24`}>
        {[
          { ...CELOSIAS_MISSION, eyebrow: "01" },
          { ...CELOSIAS_VISION, eyebrow: "02" },
          { ...CELOSIAS_VALUES, eyebrow: "03" },
        ].map((item) => (
          <motion.div key={item.title} {...reveal}>
            <p className={eyebrow}>{item.eyebrow}</p>
            <h3 className={`mt-3 text-3xl font-medium ${navy}`} style={serif}>
              {item.title}
            </h3>
            <p className="mt-4 text-sm leading-relaxed text-neutral-600 dark:text-muted-foreground">
              {item.body}
            </p>
          </motion.div>
        ))}
      </section>

      {/* CTA */}
      <section className={`${wrap} pb-16 lg:pb-24`}>
        <motion.div
          {...reveal}
          className="flex flex-col items-center gap-6 rounded-[2rem] bg-[hsl(220,45%,18%)] px-6 py-14 text-center text-white sm:py-16"
        >
          <h2 className="max-w-2xl text-[clamp(2rem,4vw,3.25rem)] font-medium leading-[1.05]" style={serif}>
            No te pierdas nuestro catálogo
          </h2>
          <p className="max-w-md text-sm text-white/70">
            {CELOSIAS_HISTORY.lead} Cerámicas, porcelanatos, sanitarios y perfiles.
          </p>
          <Link
            href={tiendaHref}
            className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-medium text-[hsl(220,45%,18%)] transition-colors hover:bg-[hsl(0,60%,42%)] hover:text-white"
          >
            Ir a la tienda
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </motion.div>
      </section>

      <footer className="mt-auto border-t border-neutral-200 px-4 py-10 text-center dark:border-border">
        <p className="text-[0.65rem] uppercase tracking-[0.2em] text-neutral-400 dark:text-muted-foreground">
          Barquisimeto, Lara · Venezuela · {CELOSIAS_BRAND_NAME}
        </p>
        <SiteFooterLinks className="mt-3" />
      </footer>
    </div>
  );
}
