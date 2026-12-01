# QA tienda — pendientes y observaciones

Pruebas en navegador (Playwright) contra Firestore `celosias-larense`, usuarios `admin@test.com` y `client@test.com`.
Todo lo creado en pruebas lleva el prefijo **ZZ TEST**.

## Pendientes

- [ ] **Restaurar subcategorías perdidas**: 130 productos editados después de creados no tienen subcategoría aunque su categoría sí tiene. Causa: bug del formulario de edición (corregido el 2026-11-26), presente desde el commit `074d00c` (2026-09-07). Se necesita respaldo/Excel original para restaurarlas, o reasignarlas a mano.
- [ ] **Pedidos de prueba #5 y #6** (nota "ZZ TEST") quedan en el historial de pedidos; borrarlos requiere hacerlo en la base de datos.
- [ ] **Revisar categorías vaciadas**: editar una categoría antes de que cargara su lista de productos la quitaba de todos sus productos (corregido 2026-11-26). Si alguna categoría real quedó sin productos tras editarla, hay que reasignarlos.
- [ ] Sin probar todavía: pasarelas de pago (Stripe/PayPal) y Cashea (requieren credenciales), configuración de tienda, estadísticas, simulación de ropa, chat entre sucursales, envío gratis desde un monto.
- [ ] **Configurar el WhatsApp de la tienda**: sin él, «Solicitar importación» se detiene con «WhatsApp no configurado».
- [ ] **Decidir moneda visual sin precio propio**: si se elige Euro (u otra) como moneda de la vitrina, los productos sin precio en esa moneda muestran el monto en USD con la etiqueta «Euro» (11,60 $ → «11,60 Euro»). Opciones: convertir con la tasa BCV o exigir precio en esa moneda.
- [ ] Revisar si productos reales apuntan a materiales ya borrados (antes del arreglo, borrar un material no lo quitaba de los productos; se ven como «Item #N»).
- [ ] Pedidos de prueba #7–#10 (nota «ZZ TEST») también quedan en el historial.

- [ ] **Datos de contacto reales** en `client/src/lib/celosias-brand.ts` → `CELOSIAS_CONTACT` (RIF, dirección, teléfono, correo). Lo vacío no se muestra en el pie ni en las páginas legales.
- [ ] **Revisión legal** de `/privacidad` y `/terminos` (borrador basado en lo que hace la app). Falta la política real de cambios y devoluciones (plazos).
- [ ] **Producción**: definir `PUBLIC_SITE_URL` con el dominio real (sitemap y robots lo usan; hoy `.env` tiene localhost).

## Observaciones (sin corregir)

- La carta de la vitrina muestra el precio como "6,10 REF" y el carrito como "$6,10" (moneda inconsistente).
- "Rechazado" en el detalle del pedido rechaza con un clic, sin confirmación.
- Guardar una categoría tarda ~5 s antes de cerrar el diálogo.
- `localhost:5000` en esta máquina lo ocupa otro proyecto (MiCheque); Applia responde en la IP de la LAN.

- El carrito no avisa si el stock bajó después de agregar; el aviso llega al pulsar Comprar.
- Las promociones solo se ven al elegir el filtro «Promociones» en la vitrina.
- Al borrar un producto de una promoción, el precio del pack no cambia; conviene revisarlo.
- «Método de pago no válido» cuando el método se borró durante la compra: correcto, pero el mensaje podría decir que ya no está disponible.
- Elegir una moneda visual la marca también como aceptada; al volver a REF no se desmarca sola.
- Códigos de descuento: sección oculta (`STORE_ADMIN_SECTIONS_HIDDEN`), no probada.

## Probado sin fallos

Promociones (crear, editar, activar/desactivar, comprar, stock al rechazar/reconfirmar, eliminar con promo en carrito), métodos de pago (crear con datos extra, editar, eliminar), materiales (crear, editar, personalizar y comprar), banners (crear con recorte, editar visibilidad por categoría, eliminar), personal (hacer empleado y permisos, volver a cliente), moneda visual, métodos de entrega (desactivar/reactivar delivery), chat del pedido, catálogo para importar.

## Bugs corregidos durante QA

- Editar producto borraba su subcategoría (efecto de poda corría al abrir con categorías vacías).
- Carrito de invitado se perdía al iniciar sesión con correo/registro (solo se unía con Google/Facebook).
- Compra fallaba con `crypto.randomUUID is not a function` al entrar por HTTP en la LAN.
- El carrito y el checkout dejaban pasar más cantidad que el stock (sumando tamaños); el pedido se creaba y después quedaba rechazado. Ahora se bloquea al agregar o subir cantidad (bajar siempre se puede) y antes de crear el pedido.
- Cambiar cantidad por `lineKey` perdía el tamaño/personalización de la línea guardada.
- Editar una categoría (renombrar y guardar) antes de que cargara su detalle enviaba `productIds: []` y la quitaba de todos sus productos. Ahora, si el detalle no cargó, no se envía la lista. Editar subcategorías no toca los productos (verificado en el código del servidor).
- El carrito no validaba stock de promociones (cada promo descuenta sus productos × cantidad); ahora usa la misma cuenta que el checkout.
- Caché del catálogo: una carga en curso durante una edición guardaba datos viejos 2 min (vitrina sin la promo recién activada, etc.). Ahora una carga iniciada antes de una invalidación no se guarda.
- **Seguridad**: cualquier usuario con sesión (incluido un cliente) podía crear, renombrar y borrar materiales globales. Ahora solo admin de plataforma, dueños o personal de tienda.
- Borrar un material no lo quitaba de los productos (seguía ofreciéndose como «Item #N» y se cobraba). Ahora se quita de base, quitables y adicionales antes de borrarlo.
- Borrar un producto lo dejaba dentro de las promociones como «Producto #N» y se seguían vendiendo. Ahora sale de las promociones; si una queda vacía, se desactiva.

## Sitio (checklist de lanzamiento, 2026-11-26)

- Política de privacidad (`/privacidad`) y términos (`/terminos`), enlazados en pies de página, registro y checkout.
- Aviso de cookies (solo almacenamiento esencial; se oculta al pulsar «Entendido»).
- 404 en español con el estilo de la marca.
- Título por página (`useDocumentTitle`).
- `sitemap.xml` con páginas reales y vitrinas activas; `robots.txt` bloquea cuenta, admin y API (en `server/seo.ts`).
- Fotos subidas: WebP al 85 % (máx. 1024 px); se borraron imágenes de `public` sin uso (Carro/Moto/Camioneta, ~10 MB).
- Errores en línea en recuperar/restablecer contraseña.
- Diálogo de compra exitosa: «¡Gracias por tu compra!».
- Todas las `<img>` tienen `alt`; sin desbordes horizontales a 375 px en inicio, acerca de, legales, tienda, login, registro y 404.
