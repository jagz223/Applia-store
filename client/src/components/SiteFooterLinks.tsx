import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { CELOSIAS_CONTACT } from "@/lib/celosias-brand";

/** Contacto (lo que esté cargado) y enlaces legales para los pies de página. */
export function SiteFooterLinks({ className }: { className?: string }) {
  const { address, city, phone, email } = CELOSIAS_CONTACT;
  const contact = [address ? `${address}, ${city}` : null, phone, email].filter(Boolean);
  return (
    <div className={cn("space-y-2 text-xs text-neutral-500 dark:text-muted-foreground", className)}>
      {contact.length > 0 ? (
        <p className="flex flex-wrap justify-center gap-x-3 gap-y-1">
          {contact.map((item) =>
            item === email ? (
              <a key={item} href={`mailto:${email}`} className="underline-offset-2 hover:underline">
                {item}
              </a>
            ) : (
              <span key={item}>{item}</span>
            ),
          )}
        </p>
      ) : null}
      <nav aria-label="Enlaces legales" className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        <Link href="/privacidad" className="underline-offset-2 hover:underline">
          Política de privacidad
        </Link>
        <Link href="/terminos" className="underline-offset-2 hover:underline">
          Términos y condiciones
        </Link>
      </nav>
    </div>
  );
}
