import { useEffect } from "react";
import { CELOSIAS_BRAND_NAME, CELOSIAS_LEGAL_NAME } from "@/lib/celosias-brand";

/** Título de la pestaña por página; sin título se usa la razón social. */
export function useDocumentTitle(title?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · ${CELOSIAS_BRAND_NAME}` : CELOSIAS_LEGAL_NAME;
  }, [title]);
}
