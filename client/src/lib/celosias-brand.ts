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

export const CELOSIAS_TAGLINE = "Su centro de compras de cerámicas, porcelanatos, sanitarios, perfiles y pinturas";

/** Hero atmosférico de la landing (acabados / exterior). */
export const CELOSIAS_HERO_IMAGE =
  "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1600&q=80";

/** Categorías destacadas en la home (enlazan a la vitrina). */
export const CELOSIAS_HOME_CATEGORIES = [
  {
    name: "Porcelanatos",
    // Sala con piso en porcelanato crema veteado
    // Respaldo (baño porcelanato azul-gris): photo-1701251786408-d0320ecaad8d
    image:
      "https://images.unsplash.com/photo-1708540084677-dc5838b37627?auto=format&fit=crop&w=800&q=80",
  },
  {
    name: "Cerámicas",
    // Cerámica beige texturizada en formato cuadrado
    image:
      "https://images.unsplash.com/photo-1780253460324-9d49f88c74fc?auto=format&fit=crop&w=1000&q=80",
  },
  {
    name: "Sanitarios",
    // Baño de diseño: mármol oscuro y madera, inodoro suspendido blanco centrado
    // Respaldos: inodoro suspendido pared blanca photo-1563204719-44395a035bb6 · primer plano con tapa semiabierta photo-1589824783837-6169889fa20f · inodoro gris oscuro photo-1650142158259-b6e4e7d876d0 · baño porcelanato gris photo-1721742606475-e08a032dbaac · suite de baño photo-1631889993959-41b4e9c6e3c5 · inodoro sobre azulejo blanco photo-1569597967185-cd6120712154
    image:
      "https://images.unsplash.com/photo-1791881039783-47a4edae9085?auto=format&fit=crop&w=800&q=80",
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
  {
    name: "Pinturas",
    // Latas de pintura abiertas vistas desde arriba, fondo blanco (Pexels). Respaldos: lata azul con rodillo photo-1585676737728-432f58d5fdba · pared con muestras pintadas photo-1760101187116-fa8409c3d9ac · persona pintando pared clara photo-1789841417999-67a24a247c90 · mano con muestras neutras photo-1557487307-4e83958100db · rodillo azul photo-1562259949-e8e7689d7828 · tapas de pintura pastel photo-1602740027538-35973ec88b9e · rodillo gris sobre pared blanca photo-1693985120993-e9b203ce7631
    image:
      "https://images.pexels.com/photos/4616238/pexels-photo-4616238.jpeg?auto=compress&cs=tinysrgb&w=900",
  },
] as const;

export const CELOSIAS_HISTORY = {
  title: "Nuestra historia",
  lead: "Desde 1996 en Barquisimeto, Lara, Venezuela.",
  body: `Celosías Larenses nace en mayo de 1996 en Barquisimeto como una organización especializada en la fabricación de romanillas o celosías —producto del cual surge su denominación comercial.

En búsqueda de satisfacer las necesidades del sector construcción, ha incorporado nuevas líneas: molduras y remates para cerámica, piezas de baño, mallas decorativas y tubos de aluminio. El estilo de las molduras varía en colores y formas, siempre actualizados, con calidad y durabilidad.

Apoyada en políticas de calidad, la empresa se ha consolidado con más de mil clientes a nivel nacional, flotilla propia y capacidad instalada para garantizar existencia y entrega oportuna a distribuidores y clientes finales.`,
};

/** Imágenes editoriales para /acerca-de (porcelanato, baños y colocación de cerámica). */
export const CELOSIAS_ABOUT_IMAGES = {
  texture:
    "https://images.unsplash.com/photo-1753605788101-04d1e653e74a?auto=format&fit=crop&w=1000&q=80",
  space:
    "https://images.unsplash.com/photo-1780253460324-9d49f88c74fc?auto=format&fit=crop&w=900&q=80",
  detail:
    "https://images.unsplash.com/photo-1631215750638-bdde5f616128?auto=format&fit=crop&w=800&q=80",
  bathroom:
    "https://images.unsplash.com/photo-1614598632980-35ee54daa5b9?auto=format&fit=crop&w=800&q=80",
  craft:
    "https://images.unsplash.com/photo-1708540084677-dc5838b37627?auto=format&fit=crop&w=700&q=80",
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
