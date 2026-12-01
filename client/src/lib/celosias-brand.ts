/** Contenido de marca Celosías Larenses (landing / acerca de). */

export const CELOSIAS_LOGO_SRC = "/brand/celosias-larenses-logo.png";

export const CELOSIAS_BRAND_NAME = "Celosías Larenses";

/** Razón social para UI de cuenta / auth. */
export const CELOSIAS_LEGAL_NAME = "Celosías Larenses C.A.";

/**
 * Datos de contacto públicos (pie de página y páginas legales).
 * shortcut: faltan los datos reales; los campos vacíos no se muestran. Completar antes de publicar.
 */
export const CELOSIAS_CONTACT = {
  rif: "",
  address: "",
  city: "Barquisimeto, Lara, Venezuela",
  phone: "",
  email: "",
};

/** Fecha de la última actualización de las páginas legales. */
export const CELOSIAS_LEGAL_UPDATED_AT = "26 de noviembre de 2026";

export const CELOSIAS_TAGLINE = "Su centro de compras de cerámicas, porcelanatos y sanitarios";

/** Hero atmosférico de la landing (acabados / exterior). */
export const CELOSIAS_HERO_IMAGE =
  "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1600&q=80";

/** Categorías destacadas en la home (enlazan a la vitrina). */
export const CELOSIAS_HOME_CATEGORIES = [
  {
    name: "Porcelanatos",
    // Baño con gran formato en muro y piso
    image:
      "https://images.unsplash.com/photo-1600566752355-35792bedcfea?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Cerámicas",
    // Baño de lujo: muro y mesada negros con vetas doradas (toma editorial)
    image:
      "https://images.unsplash.com/photo-1683640862718-c001169c8514?auto=format&fit=crop&w=1000&q=80",
  },
  {
    name: "Sanitarios",
    // Suite de baño (antes lavamanos)
    image:
      "https://images.unsplash.com/photo-1631889993959-41b4e9c6e3c5?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Griferías",
    image:
      "https://images.unsplash.com/photo-1609210884848-2d530cfb2a07?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Lavamanos",
    image: "/brand/categories/lavamanos.jpg",
  },
  {
    name: "Perfiles",
    image: "/brand/categories/perfiles.jpg",
  },
] as const;

export const CELOSIAS_HISTORY = {
  title: "Nuestra historia",
  lead: "Desde 1996 en Barquisimeto, Lara, Venezuela.",
  body: `Celosías Larenses nace en mayo de 1996 en Barquisimeto como una organización especializada en la fabricación de romanillas o celosías —producto del cual surge su denominación comercial.

En búsqueda de satisfacer las necesidades del sector construcción, ha incorporado nuevas líneas: molduras y remates para cerámica, piezas de baño, mallas decorativas y tubos de aluminio. El estilo de las molduras varía en colores y formas, siempre actualizados, con calidad y durabilidad.

Apoyada en políticas de calidad, la empresa se ha consolidado con más de mil clientes a nivel nacional, flotilla propia y capacidad instalada para garantizar existencia y entrega oportuna a distribuidores y clientes finales.`,
};

/** Imágenes editoriales para /acerca-de (atmósfera de obra y acabados). */
export const CELOSIAS_ABOUT_IMAGES = {
  texture:
    "https://images.unsplash.com/photo-1615874959474-d609969a20ed?auto=format&fit=crop&w=1000&q=80",
  space:
    "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=900&q=80",
  detail:
    "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=800&q=80",
  bathroom:
    "https://images.unsplash.com/photo-1552321554-5fefe8c9ef14?auto=format&fit=crop&w=800&q=80",
  craft:
    "https://images.unsplash.com/photo-1503387762-592deb58ef4e?auto=format&fit=crop&w=700&q=80",
} as const;

export const CELOSIAS_MISSION = {
  title: "Misión",
  body: `Lograr un crecimiento progresivo y expansivo que consolide a Celosías Larenses en el mercado, proveiendo al área de la construcción y la decoración una amplia gama de productos y alternativas, para fortalecer cada vez más la presencia de la organización.`,
};

export const CELOSIAS_VISION = {
  title: "Visión",
  body: `Atender la necesidad social con mayor efectividad y al más bajo costo posible: incorporar variedad de productos para cubrir construcción y decoración, minimizar costos, optimizar recursos y adaptarse a la situación económica del país, manteniendo el ritmo de crecimiento desde su fundación.`,
};

export const CELOSIAS_VALUES = {
  title: "Valores",
  body: `Transparencia en las operaciones, honestidad e integridad en cada negociación. Valoramos el aporte de cada integrante del personal y las herramientas de administración: planificación, organización, supervisión y control.

En cada operación buscamos optimizar recursos y combinar el factor económico con la mejor calidad en productos y servicios. La experiencia y el conocimiento del ramo de quien dirige la organización han sido esenciales para el crecimiento progresivo de Celosías Larenses.`,
};
