import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

const STORAGE_KEY = "cookie-notice-accepted";

/** Aviso informativo: solo se usa almacenamiento esencial (sesión, carrito, preferencias). */
export function CookieNotice() {
  const [visible, setVisible] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) !== "1";
    } catch {
      return true;
    }
  });
  if (!visible) return null;

  function accept() {
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Sin almacenamiento (modo privado estricto): se oculta solo en esta visita.
    }
    setVisible(false);
  }

  return (
    <div
      role="region"
      aria-label="Aviso de cookies"
      className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-xl rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-lg sm:inset-x-6"
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        Usamos el almacenamiento de tu navegador solo para mantener tu sesión, tu carrito y tus preferencias. No
        usamos cookies de publicidad.{" "}
        <Link href="/privacidad" className="font-medium text-foreground underline underline-offset-2">
          Política de privacidad
        </Link>
      </p>
      <div className="mt-3 flex justify-end">
        <Button type="button" size="sm" className="rounded-full" onClick={accept}>
          Entendido
        </Button>
      </div>
    </div>
  );
}
