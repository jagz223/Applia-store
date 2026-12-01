import type { ReactNode } from "react";
import { Link } from "wouter";
import { useDocumentTitle } from "@/hooks/use-document-title";
import {
  CELOSIAS_CONTACT,
  CELOSIAS_LEGAL_NAME,
  CELOSIAS_LEGAL_UPDATED_AT,
} from "@/lib/celosias-brand";

function LegalLayout({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  useDocumentTitle(title);
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden bg-[#F7F8FA] text-[hsl(220,70%,16%)] dark:bg-background dark:text-foreground">
      <article className="mx-auto w-full max-w-3xl px-4 py-10 min-[400px]:px-6 sm:px-8 lg:py-16">
        <p className="mb-4 text-center text-[0.65rem] font-semibold uppercase tracking-[0.28em] text-[hsl(0,72%,42%)]">
          {eyebrow}
        </p>
        <h1 className="text-center font-display text-[clamp(1.9rem,6vw,3.5rem)] font-bold uppercase leading-[0.95] tracking-[-0.02em] text-[hsl(220,70%,18%)] dark:text-foreground">
          {title}
        </h1>
        <p className="mt-4 text-center text-xs text-neutral-500 dark:text-muted-foreground">
          Última actualización: {CELOSIAS_LEGAL_UPDATED_AT}
        </p>
        <div className="mt-10 space-y-8 text-[0.95rem] leading-relaxed text-neutral-700 dark:text-muted-foreground [&_h2]:mb-3 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-[hsl(220,70%,18%)] dark:[&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
          {children}
        </div>
      </article>
    </div>
  );
}

/** Responsable con RIF y dirección cuando estén cargados. */
function ResponsibleParty() {
  const { rif, address, city } = CELOSIAS_CONTACT;
  return (
    <>
      <strong>{CELOSIAS_LEGAL_NAME}</strong>
      {rif ? `, RIF ${rif}` : ""}, con domicilio en {address ? `${address}, ` : ""}
      {city}
    </>
  );
}

function ContactChannels() {
  const { email, phone } = CELOSIAS_CONTACT;
  return (
    <ul>
      {email ? (
        <li>
          Correo: <a className="underline underline-offset-2" href={`mailto:${email}`}>{email}</a>
        </li>
      ) : null}
      {phone ? <li>Teléfono: {phone}</li> : null}
      <li>El chat de la tienda o el chat dentro de tu pedido, en «Mis pedidos».</li>
    </ul>
  );
}

export function PrivacyPage() {
  return (
    <LegalLayout eyebrow="Legal" title="Política de privacidad">
      <section>
        <h2>1. Quién es responsable de tus datos</h2>
        <p>
          <ResponsibleParty />, es responsable del tratamiento de los datos personales que entregas al usar esta
          tienda en línea.
        </p>
      </section>

      <section>
        <h2>2. Qué datos recolectamos</h2>
        <ul>
          <li>
            <strong>Cuenta:</strong> nombre, correo, teléfono y contraseña (se guarda cifrada). Si entras con Google
            o Facebook, recibimos tu nombre, correo y foto de perfil de ese servicio.
          </li>
          <li>
            <strong>Pedidos:</strong> productos, cantidades, montos, método de entrega, sucursal elegida y las notas
            que escribas.
          </li>
          <li>
            <strong>Ubicación de entrega:</strong> el punto que marques en el mapa, solo si eliges delivery.
          </li>
          <li>
            <strong>Pagos:</strong> la referencia, el monto y la imagen del comprobante que subes. Si pagas con una
            pasarela en línea, los datos de tu tarjeta o cuenta los procesa esa pasarela; nosotros no los vemos ni
            los guardamos.
          </li>
          <li>
            <strong>Mensajes:</strong> lo que escribas en el chat con la tienda o en el chat de un pedido.
          </li>
          <li>
            <strong>Notificaciones:</strong> si las aceptas, un identificador de tu navegador para enviarte avisos
            sobre tus pedidos.
          </li>
        </ul>
      </section>

      <section>
        <h2>3. Para qué los usamos</h2>
        <ul>
          <li>Registrar y procesar tus pedidos, y verificar tus pagos.</li>
          <li>Coordinar la entrega o el retiro en la sucursal.</li>
          <li>Responder tus consultas y avisarte de cambios en el estado de tus pedidos.</li>
          <li>Proteger tu cuenta y prevenir fraudes o usos indebidos.</li>
        </ul>
        <p className="mt-3">No vendemos ni alquilamos tus datos personales.</p>
      </section>

      <section>
        <h2>4. Con quién los compartimos</h2>
        <p>Solo con los proveedores que necesitamos para que la tienda funcione:</p>
        <ul>
          <li>Google Firebase, para la base de datos, el almacenamiento de imágenes y las notificaciones.</li>
          <li>Servicios de mapas, para mostrar el mapa y calcular la distancia de entrega.</li>
          <li>Las pasarelas de pago que elijas al comprar.</li>
          <li>WhatsApp, cuando envías una solicitud de importación, con el detalle de esa solicitud.</li>
        </ul>
        <p className="mt-3">También podemos entregarlos a una autoridad competente cuando la ley lo exija.</p>
      </section>

      <section>
        <h2>5. Cookies y almacenamiento del navegador</h2>
        <p>
          Usamos el almacenamiento de tu navegador solo para lo esencial: mantener tu sesión iniciada, guardar tu
          carrito, recordar tus preferencias (como el modo oscuro) y que ya viste el aviso de cookies. No usamos
          cookies de publicidad ni de analítica de terceros. Si borras estos datos, se cerrará tu sesión y se
          vaciará el carrito guardado en el navegador.
        </p>
      </section>

      <section>
        <h2>6. Cuánto tiempo los guardamos</h2>
        <p>
          Mientras tu cuenta esté activa. Los datos de pedidos y pagos los conservamos el tiempo que exijan las
          obligaciones contables y fiscales. El carrito se vacía automáticamente cada 24 horas.
        </p>
      </section>

      <section>
        <h2>7. Tus derechos</h2>
        <p>
          Puedes pedir acceso a tus datos, corregirlos o solicitar que eliminemos tu cuenta, de acuerdo con el
          derecho de acceso a la información y protección de datos (habeas data) de la Constitución de la
          República Bolivariana de Venezuela. Escríbenos por cualquiera de estos medios:
        </p>
        <ContactChannels />
      </section>

      <section>
        <h2>8. Menores de edad</h2>
        <p>La tienda no está dirigida a menores de 18 años sin la supervisión de un representante.</p>
      </section>

      <section>
        <h2>9. Cambios a esta política</h2>
        <p>
          Si cambiamos esta política, publicaremos la nueva versión en esta página con su fecha de actualización.
          Consulta también los <Link href="/terminos" className="underline underline-offset-2">Términos y condiciones</Link>.
        </p>
      </section>
    </LegalLayout>
  );
}

export function TermsPage() {
  return (
    <LegalLayout eyebrow="Legal" title="Términos y condiciones">
      <section>
        <h2>1. Aceptación</h2>
        <p>
          Estos términos regulan las compras en la tienda en línea de <ResponsibleParty />. Al crear una cuenta o
          hacer un pedido aceptas estos términos y la{" "}
          <Link href="/privacidad" className="underline underline-offset-2">Política de privacidad</Link>.
        </p>
      </section>

      <section>
        <h2>2. Cuenta</h2>
        <p>
          Eres responsable de que los datos de tu cuenta sean correctos y de mantener tu contraseña en reserva.
          Podemos suspender cuentas que se usen para fraudes o pedidos falsos.
        </p>
      </section>

      <section>
        <h2>3. Precios y disponibilidad</h2>
        <ul>
          <li>Los precios se muestran en la moneda de referencia de la tienda e incluyen IVA.</li>
          <li>El equivalente en bolívares se calcula con la tasa oficial del BCV vigente al momento de la compra.</li>
          <li>Los productos y las promociones están sujetos a disponibilidad de inventario.</li>
          <li>Algunos productos se venden por caja; la cantidad se ajusta a cajas completas.</li>
        </ul>
      </section>

      <section>
        <h2>4. Pedidos y pagos</h2>
        <ul>
          <li>
            Un pedido queda registrado cuando confirmas la compra. Si pagas por transferencia, debes indicar la
            referencia, el monto y subir el comprobante.
          </li>
          <li>
            La tienda verifica el pago y actualiza el estado del pedido. Puedes seguirlo en «Mis pedidos».
          </li>
          <li>
            La tienda puede rechazar un pedido si el pago no se puede verificar o si no hay inventario suficiente.
            Si ya pagaste, coordinaremos contigo la devolución del monto.
          </li>
        </ul>
      </section>

      <section>
        <h2>5. Entrega y retiro</h2>
        <ul>
          <li>
            <strong>Delivery:</strong> el costo depende de la distancia a la sucursal y se muestra antes de confirmar.
          </li>
          <li>
            <strong>Retiro en tienda:</strong> retiras el pedido en la sucursal elegida cuando esté listo.
          </li>
          <li>Te avisaremos por la app cuando el pedido cambie de estado.</li>
        </ul>
      </section>

      <section>
        <h2>6. Solicitudes de importación</h2>
        <p>
          Los productos del catálogo para importar se solicitan por WhatsApp. Esa solicitud no crea un pedido ni un
          cobro en la tienda: el precio, el plazo y la confirmación se acuerdan directamente con la tienda.
        </p>
      </section>

      <section>
        <h2>7. Cambios y devoluciones</h2>
        <p>
          Si un producto llega dañado o no corresponde a tu pedido, escríbenos por el chat de ese pedido para
          coordinar su revisión, cambio o devolución.
        </p>
      </section>

      <section>
        <h2>8. Ley aplicable</h2>
        <p>Estos términos se rigen por las leyes de la República Bolivariana de Venezuela.</p>
      </section>

      <section>
        <h2>9. Contacto</h2>
        <ContactChannels />
      </section>
    </LegalLayout>
  );
}
