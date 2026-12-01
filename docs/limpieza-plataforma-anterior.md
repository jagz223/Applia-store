# Limpieza: restos de la plataforma anterior

Revisión del 26 de noviembre de 2026. Lista de todo lo que **no es de la tienda** y viene de la plataforma anterior: servicios con profesionales y reservas, y su módulo de movilidad («Go»: taxi, envíos, choferes y centrales). **Todavía no se borró nada.**

## Cómo se hizo

- Grafo de imports desde `client/src/main.tsx`: la app carga 250 de 422 archivos de `client/src` y `shared`.
- Cruce de las rutas que registra el servidor contra las URLs `/api/...` que llama el cliente.
- Conteo de documentos por colección en Firestore (solo lectura).
- Búsqueda de nombres de marca en código, correos, PDF y manifiestos.

**«genfeb» no aparece en ningún archivo.** Los restos de la plataforma anterior se llaman **«Applia»** y **«Applia Go»** en el código y en los textos.

---

## 0. Seguridad: corregir ya

- [ ] **`POST /api/auth/seed-admin`** (`server/routes-auth.ts`). En producción, cualquiera que envíe la cabecera `x-admin-key: applia-admin-secret-2024` (la clave está escrita en el código) crea el usuario administrador `admin@applia.com` con contraseña `admin123456` y recibe su token. Hoy ese usuario no existe en la base de la tienda. **Hay que borrar la ruta.**

## 1. Decisiones antes de borrar

Estas piezas las usa la tienda, pero dependen de la plataforma anterior.

- [ ] **Delivery con choferes.** Cuando un pedido con delivery queda listo, la tienda crea un «viaje de paquete» (`server/pack-rides.ts`) y espera a que un chofer de Applia Go lo acepte (`server/store-order-delivery.ts`, `client/src/pages/StoreAdminOrderDelivery.tsx`, calificación del chofer en `StoreAdminDeliveryRatePrompt.tsx`). En esta app no hay ninguna pantalla para choferes, así que nadie puede aceptar esos viajes.
  - **Opción A, delivery propio:** la tienda marca «enviado» y «completado» a mano. Se borra todo el módulo de movilidad (punto 4.2).
  - **Opción B, choferes externos:** requiere una app de choferes que ya no existe aquí. Se conserva el módulo de envíos.
- [ ] **Modelo multi-tienda.** La app permite crear tiendas (`/tienda/crear`), listar tiendas (`/tienda`) y cobrar una suscripción de visibilidad (`/tienda/:slug/pago`, `server/store-subscription*.ts`). Es del modelo de Applia como plataforma de tiendas. Si solo existirá Celosías Larenses, se puede quitar. En Firestore hay 2 tiendas.
- [ ] **Roles de la plataforma.** `tiSupport`, `central` y «asociado» (profesional) son de la plataforma anterior. La tienda solo necesita admin, dueño, empleado y cliente.

## 2. Lo que ven los clientes (prioridad alta)

- [ ] **Correos de registro y de recuperar contraseña** dicen «Registro en Applia…» y «Restablecer contraseña — Applia». El remitente por defecto es `Applia <onboarding@resend.dev>`. (`server/mail/resend-mailer.ts`)
- [ ] **PayPal** muestra «Applia» como comercio (`server/paypal.ts`, `brand_name`).
- [ ] Aviso de notificaciones en iPhone: «…e instala Applia» (`client/src/components/PushPermissionReminder.tsx`).
- [ ] Calificación del delivery: «Para seguir usando Applia necesitamos tu valoración…» (`client/src/components/rating/GoRideRatingDialog.tsx`).
- [ ] Facturas PDF: «Esta factura fue generada automáticamente por Applia» y «Saldo Applia» (`server/invoices.ts`). Son facturas de reservas y del saldo.
- [ ] El identificador que se envía a los servicios de mapas dice «Applia-Store/1.0 (mapa taxi…)» (`server/routes-maps.ts`, `server/maps-route-service.ts`, `server/maps-snap-road.ts`).
- [ ] Notificación de cambio de rol: «Tu rol en Applia cambió» (`server/role-change-notify.ts`).

## 3. Código del cliente

### 3.1 Archivos que la app ya no carga (174)

Se pueden borrar sin tocar la tienda. La lista completa está en el **Anexo A**. Por tema:

- **Servicios y profesionales:** `use-provider-data.ts`, `use-provider-subscription-monthly-usd.ts`, `use-show-become-pro.ts`, `provider-terms-of-use-es.tsx`, `professional-verification-banner-messages.ts`, `listing-subscription-ribbon-copy.ts`, `provider-listing-subscription.ts`, `edit-service-return-path.ts`, `chat-booking-ui-copy.ts`, `invoice-pdf.ts`, `use-associate-onboarding-incomplete.ts`, `associate-onboarding-storage.ts`.
- **Movilidad, taxi, choferes y centrales:** `use-central.ts`, `use-central-wide-layout.ts`, `central-*.ts` (6), `driver-*.ts` (3), `go-*.ts` (8), `taxi-*.ts` (4), `mobility-ride-history-*.ts` (3), `fleet-map-marker-*.ts` (3), `live-navigation-route.ts`, `ride-location-emit.ts`, `android-driver-foreground.ts`, `stop-driver-offer-sw-alarm.ts`, `summarize-route-label.ts`, `driving-route-fetch-backoff.ts`, `google-maps.ts`, `types/leaflet-rotate.d.ts`.
- **Vehículos:** `use-nhtsa-vpic.ts`, `nhtsa-vpic.ts`.
- **Plataforma (admin general, roles, códigos promocionales, soporte):** `admin-api.ts`, `admin-user-edit.ts`, `role-catalog-utils.ts`, `role-form-permissions.ts`, `user-permissions.ts`, `use-promotional-codes.ts`, `use-public-promotional-codes.ts`, `use-promotional-expiry-clock.ts`, `public-promo-notification-ui.ts`, `use-support-chat.ts`, `use-stores-catalog.ts`.
- **Componentes genéricos sin uso** (no son de la plataforma anterior; limpieza opcional): 17 componentes de `components/ui/` (accordion, drawer, sidebar, slider…), `PhotoCapture.tsx`, `AccessGateLoading.tsx`, `SettingsAvatarEditor.tsx`, `AccountRecoverySetup.tsx`, `i18n.ts`, entre otros.
- **De la tienda pero sin uso:** `StoreSettingsCta.tsx`, `StoreShowcaseCardImage.tsx`, `store-location-geocode.ts`.

### 3.2 Archivos que la tienda usa pero tienen restos dentro

No se borran: hay que limpiarlos o renombrarlos.

- [ ] `client/src/hooks/use-socket.tsx`: escucha `notification:booking` e invalida datos de reservas, billetera, proveedor y facturas (130 referencias).
- [ ] `client/src/lib/auth-utils.ts`: «hazte profesional», panel de central y de asociado.
- [ ] `client/src/lib/notification-filters.ts`: filtros de notificaciones de billetera y reservas.
- [ ] `client/src/pages/Notifications.tsx`: avisos de pánico de pasajero o chofer.
- [ ] `client/src/components/chat/ChatWindow.tsx`, `hooks/use-chat.ts`: textos y lógica de reservas.
- [ ] `client/src/hooks/use-auth.ts`: campos `provider` y `acceptedProviderTermsOfUse`.
- [ ] `client/src/lib/map-geolocation.ts`, `driver-geolocation.ts`, `go-driver-bubble-capability.ts`, `components/TwaTouchGuard.tsx`: ubicación del chofer y app Android (TWA).
- [ ] **Renombrar** `client/src/components/taxi/*` (selector de ubicación y mapa) a `components/maps/`: los usa el checkout de la tienda.
- [ ] **Renombrar** `components/rating/GoRideRatingDialog.tsx`: lo usa la calificación del delivery (si se mantiene, ver 1).
- [ ] `shared/routes.ts`: contrato de API con proveedores, servicios, reservas y pagos. El cliente solo usa la parte de autenticación.
- [ ] `shared/schema.ts`: tablas de Postgres (`providers`, `services`, `bookings`). Las importa `shared/routes.ts`.
- [ ] `shared/catalog-service-categories.ts`, `create-service-catalog-context.ts`, `default-categories.ts`, `provider-preparation.ts`, `service-listing-profile.ts`, `associate-role-access.ts`, `role-change-notification.ts`: se cargan solo por las cadenas de imports anteriores.

## 4. Código del servidor

El servidor arranca todo al iniciar, aunque la tienda no lo use. Las rutas sin uso por módulo están en el **Anexo B**.

### 4.1 Servicios, profesionales y reservas

- [ ] `server/routes.ts`: alta y edición de proveedores, servicios, vehículos y catálogo (20 rutas sin uso; las 6 «usadas» solo las referencia `use-socket`).
- [ ] `server/routes-applia.ts`: reservas, pagos en garantía (escrow), billetera, recargas y retiros (53 rutas sin uso). **Conservar** las de notificaciones (`/api/notifications…`), que sí usa la tienda.
- [ ] `server/routes-admin.ts`: panel admin de la plataforma: profesionales, verificaciones, retiros, comisiones y tarifas (42 de 47 sin uso).
- [ ] `server/routes-invoices.ts`, `server/invoices.ts`: facturas de reservas y del saldo (no son las facturas de pedidos de la tienda).
- [ ] `server/routes-roles.ts`, `server/role-change-notify.ts`, `server/resolve-user-permissions.ts`: roles de la plataforma.
- [ ] `server/routes-paypal.ts`: PayPal para reservas (9 rutas sin uso). La tienda cobra con PayPal por `store-payment-checkout.ts`; verificar antes de borrar.
- [ ] `server/services/`: `booking.service.ts`, `catalog.service.ts`, `vehiclesdb.service.ts`, `nhtsa-vehicle-years.service.ts`, `promotional-code.service.ts`, `admin-user-registration.service.ts`. **Conservar** `notification.service.ts` y `user.service.ts` si los usa la tienda.
- [ ] `associate-verification-admin.ts`, `associate-verification-promo-prefund.ts`, `maybe-verify-professional.ts`, `provider-listing-catalog-guard.ts`, `service-booking-chat.ts`, `service-category-validation.ts`, `category-visibility.ts`, `subscription-fees.ts`, `subscription-invoice-metadata.ts`, `platform-commission-rate.ts`, `public-promotional-code-notify.ts`, `admin-dashboard-stats.ts`, `account-change-notify-admins.ts`.
- [ ] Ya no se cargan: `routes-reviews.ts`, `storage-hybrid.ts`, `storage.ts`, `support-chat.ts`, `account-recovery.ts`.
- [ ] Postgres y Replit: `server/db.ts`, `server/replit_integrations/` (inicio de sesión de Replit con Postgres), `drizzle.config.ts`. La tienda usa Firestore.
- [ ] Al arrancar se purgan «categorías retiradas» de servicios (`server/routes.ts`).

### 4.2 Movilidad «Applia Go» (taxi, envíos, choferes, centrales)

Depende de la decisión del punto 1.

- [ ] `mobility-rides.ts` (21 rutas, ninguna usada), `mobility-*.ts` (8 archivos), `go-*.ts` (11), `routes-central.ts` (18 rutas, ninguna usada), `central-*.ts` (6), `dispatch-companies.ts`, `driver-busy-cross-module.ts`, `fare-resolver.ts`, `pack-fares.ts`, `ride-fare-apply.ts`, `negotiation-cross-withdraw.ts`.
- [ ] `pack-rides.ts`: 21 de 22 rutas sin uso. Lo usa el delivery de la tienda (ver punto 1).
- [ ] Al arrancar se cargan los viajes activos y la presencia de choferes (`mobility-active-rides-boot`, `go-driver-presence-store`). Esto está en `server/routes.ts`.
- [ ] `server/socket.ts`: eventos de viajes y choferes.
- [ ] Rutas de vehículos: `/api/vehiclesdb/*` y `/api/vehicle-years`.

### 4.3 Almacenamiento

- [ ] `server/storage-firestore.ts` (6650 líneas), `server/storage-applia.ts` (4786) y `server/storage-contracts.ts`: tienen métodos de proveedores, servicios, reservas, billetera, viajes, centrales y roles. Se limpian al final, cuando se borren sus rutas.

## 5. `shared/`

Además de los del punto 3.2, son de la plataforma anterior. Los marcados con (S) los usa solo el servidor:

`account-recovery`, `admin-active-providers-directory` (S), `admin-audit-payment-meta` (S), `admin-user-registration` (S), `associate-dashboard-activity`, `become-driver-copy`, `become-driver-eligibility`, `booking-payment` (S), `catalog-focus-form-copy`, `catalog-service-visibility-policy` (S), `central-active-service-for-central` (S), `central-affiliation` (S), `central-fleet` (S), `central-member` (S), `create-service-form-schema`, `dashboard-activity-copy`, `dashboard-activity-details`, `default-subcategories` (S), `dispatch-company` (S), `ecuador-calendar` (S), `go-brands` (S), `go-cancellation-feedback` (S), `go-driver-offer-kind`, `go-driver-subscription` (S), `go-negotiation-board-segments` (S), `go-public-user-stats` (S), `go-three-services-reminder-copy`, `mobility-fare-quote` (S), `mobility-negotiation` (S), `mobility-ride-history` (S), `mobility-ui-labels` (S), `my-services-display-policy`, `platform-commission` (S), `professional-listing-subscription` (S), `professional-verification` (S), `promotional-code-schema` (S), `promotional-code-utils` (S), `provider-categories` (S), `provider-category-membership` (S), `provider-go` (S), `provider-listing-owner-messages` (S), `provider-listing-subscription` (S), `provider-primary-catalog-service` (S), `provider-subscription-fee` (S), `provider-transport` (S), `public-promotional-notifications` (S), `public-service-price` (S), `schema-applia` (S), `schema-reviews`, `service-belongs-to-brand` (S), `skills-schema` (S), `subcategory-monthly-demand` (S), `subscription-category-fees` (S), `subscription-invoice` (S), `support-chat`, `support-contact`, `vehicle-change-proposal` (S), `vehicle-schema` (S), `wallet-limits` (S), `wallet-notifications` (S).

Sin uso pero de la tienda: `store-locations`, `store-promotion-items`, `store-promotion-pricing`.

## 6. Datos en Firestore (base de la tienda)

No hay proveedores, servicios, reservas ni viajes. Quedan estos documentos de la plataforma anterior:

| Colección | Documentos | Qué es |
|---|---|---|
| `documents` | 1 | Documentos de verificación de profesionales |
| `invoices` | 1 | Factura de reserva o de saldo |
| `payments` | 1 | Pago de reserva |
| `wallet_transfers` | 1 | Movimiento de billetera |
| `withdrawal_rejections` | 1 | Retiro rechazado |
| `account_change_requests` | 1 | Solicitud de cambio de cuenta (revisar antes de borrar) |
| `admin_audit_log` | 1 | Auditoría del admin de la plataforma (revisar) |
| `platform_settings` | 1 | Comisión y tarifas de movilidad (revisar) |
| `roles` / `user_roles` | 4 / 1 | Roles de la plataforma (depende del punto 1) |

El código declara además colecciones vacías en esta base (`providers`, `services`, `bookings`, `vehicles`, `mobility_*`, `go_*`, `reviews`, `coupons`, `promotional_codes`, `escrow_payments`…); se quitan de `FIRESTORE_COLLECTIONS` junto con su código.

## 7. Dependencias npm

- [ ] **Ya no se usan:** `@paypal/checkout-server-sdk`, `leaflet-rotate`, `passport-local`, `pdfmake`, `jspdf`, `next-themes`, `react-icons`, `ws`.
- [ ] **Sobran después de quitar Postgres y Replit:** `pg`, `connect-pg-simple`, `openid-client`, `passport`, `express-session`, `memorystore`, `memoizee`, `drizzle-kit`, `drizzle-orm`, `drizzle-zod`, `@replit/vite-plugin-*` (3).
- [ ] **Solo los usan componentes sin uso:** `vaul`, `input-otp`, `react-resizable-panels`.

## 8. Otros archivos del repositorio

- [ ] Documentos de la plataforma anterior: `COMPARISON_ANALYSIS.md` (Applia vs BookingDo), `docs/DOCUMENTACION_TECNICA_SERVICIOS.html`, `docs/REGISTRO_ACTIVIDADES.html`, `docs/MODULO_TIENDAS_PLAN_IMPLEMENTACION.html`, `docs/SERVIDORES_GRATUITOS_DEMO.md`. Revisar `DEPLOYMENT_*.md` y `README.md`.
- [ ] `System.Drawing.Drawing2D.GraphicsPath` en la raíz: archivo basura de 1,8 KB.
- [ ] `script/seed-firestore.ts`, `seed-roles.ts`, `seed-users.ts`: datos de ejemplo de la plataforma (revisar).
- [ ] `server/seo.ts`: `assetlinks.json` y huellas de la app Android `com.applia.www.twa` (no habrá app móvil).
- [ ] `package.json`: el proyecto se llama `"applia"`.

## Orden sugerido

1. Borrar `seed-admin` (seguridad).
2. Cambiar los textos «Applia» que ven los clientes (correos, PayPal, avisos).
3. Decidir el delivery y el modelo multi-tienda (punto 1).
4. Borrar los archivos que ya no se cargan (Anexo A) y los documentos viejos.
5. Quitar rutas y módulos del servidor por bloques (servicios, después movilidad), probando la tienda después de cada bloque.
6. Limpiar el almacenamiento, `shared/`, las dependencias y los datos de Firestore.


---

## Anexo A — Archivos de cliente/shared que la app no carga (174)

Generado con el grafo de imports desde `client/src/main.tsx`. «(lo usa el servidor)» = sigue importado por el servidor; se va cuando se borre el módulo del servidor que lo usa.

- [ ] `client/src/components/AccessGateLoading.tsx`
- [ ] `client/src/components/PhotoCapture.tsx`
- [ ] `client/src/components/account-recovery/RecoveryQuestionsForm.tsx`
- [ ] `client/src/components/chat/index.ts`
- [ ] `client/src/components/listing-subscription-ribbon-copy.ts`
- [ ] `client/src/components/professional-verification-banner-messages.ts`
- [ ] `client/src/components/settings/SettingsAvatarEditor.tsx`
- [ ] `client/src/components/store/StoreSettingsCta.tsx`
- [ ] `client/src/components/store/StoreShowcaseCardImage.tsx`
- [ ] `client/src/components/ui/accordion.tsx`
- [ ] `client/src/components/ui/aspect-ratio.tsx`
- [ ] `client/src/components/ui/breadcrumb.tsx`
- [ ] `client/src/components/ui/collapsible.tsx`
- [ ] `client/src/components/ui/context-menu.tsx`
- [ ] `client/src/components/ui/drawer.tsx`
- [ ] `client/src/components/ui/hover-card.tsx`
- [ ] `client/src/components/ui/input-otp.tsx`
- [ ] `client/src/components/ui/menubar.tsx`
- [ ] `client/src/components/ui/navigation-menu.tsx`
- [ ] `client/src/components/ui/pagination.tsx`
- [ ] `client/src/components/ui/progress.tsx`
- [ ] `client/src/components/ui/resizable.tsx`
- [ ] `client/src/components/ui/scroll-area.tsx`
- [ ] `client/src/components/ui/separator.tsx`
- [ ] `client/src/components/ui/sidebar.tsx`
- [ ] `client/src/components/ui/slider.tsx`
- [ ] `client/src/components/ui/toggle-group.tsx`
- [ ] `client/src/components/ui/toggle.tsx`
- [ ] `client/src/constants/provider-terms-of-use-es.tsx`
- [ ] `client/src/hooks/use-associate-onboarding-incomplete.ts`
- [ ] `client/src/hooks/use-category-image-url-validation.ts`
- [ ] `client/src/hooks/use-central-wide-layout.ts`
- [ ] `client/src/hooks/use-central.ts`
- [ ] `client/src/hooks/use-desktop-viewport.ts`
- [ ] `client/src/hooks/use-mobile.tsx`
- [ ] `client/src/hooks/use-nhtsa-vpic.ts`
- [ ] `client/src/hooks/use-promotional-codes.ts`
- [ ] `client/src/hooks/use-promotional-expiry-clock.ts`
- [ ] `client/src/hooks/use-provider-data.ts`
- [ ] `client/src/hooks/use-provider-subscription-monthly-usd.ts`
- [ ] `client/src/hooks/use-public-promotional-codes.ts`
- [ ] `client/src/hooks/use-show-become-pro.ts`
- [ ] `client/src/hooks/use-stores-catalog.ts`
- [ ] `client/src/hooks/use-support-chat.ts`
- [ ] `client/src/lib/admin-api.ts`
- [ ] `client/src/lib/admin-user-edit.ts`
- [ ] `client/src/lib/android-driver-foreground.ts`
- [ ] `client/src/lib/associate-onboarding-storage.ts`
- [ ] `client/src/lib/category-icon-image-verify.ts`
- [ ] `client/src/lib/central-affiliation-notification-path.ts`
- [ ] `client/src/lib/central-dashboard-hrefs.ts`
- [ ] `client/src/lib/central-fleet-position.ts`
- [ ] `client/src/lib/central-fleet-work-accent.ts`
- [ ] `client/src/lib/central-taxi-history-api.ts`
- [ ] `client/src/lib/central-viewport-layout.ts`
- [ ] `client/src/lib/chat-booking-ui-copy.ts`
- [ ] `client/src/lib/decimal-usd-input.ts`
- [ ] `client/src/lib/driver-bubble-receive-accent.ts`
- [ ] `client/src/lib/driver-receive-mode-caption.ts`
- [ ] `client/src/lib/driver-work-mode-telemetry.ts`
- [ ] `client/src/lib/driving-route-fetch-backoff.ts`
- [ ] `client/src/lib/edit-service-return-path.ts`
- [ ] `client/src/lib/fleet-map-marker-color.ts`
- [ ] `client/src/lib/fleet-map-marker-size.ts`
- [ ] `client/src/lib/fleet-map-marker-spread.ts`
- [ ] `client/src/lib/go-active-ride-chat.ts`
- [ ] `client/src/lib/go-cancellation-feedback-api.ts`
- [ ] `client/src/lib/go-driver-bubble-mode.ts`
- [ ] `client/src/lib/go-driver-central-affiliation.ts`
- [ ] `client/src/lib/go-driver-receive-mode.ts`
- [ ] `client/src/lib/go-driver-vehicle-form.ts`
- [ ] `client/src/lib/go-viewport-layout.ts`
- [ ] `client/src/lib/google-maps.ts`
- [ ] `client/src/lib/i18n.ts`
- [ ] `client/src/lib/invoice-pdf.ts`
- [ ] `client/src/lib/live-navigation-route.ts`
- [ ] `client/src/lib/mobility-ride-history-api.ts`
- [ ] `client/src/lib/mobility-ride-history-events.ts`
- [ ] `client/src/lib/mobility-ride-history-mappers.ts`
- [ ] `client/src/lib/nhtsa-vpic.ts`
- [ ] `client/src/lib/open-go-chat.ts`
- [ ] `client/src/lib/provider-listing-subscription.ts`
- [ ] `client/src/lib/public-promo-notification-ui.ts`
- [ ] `client/src/lib/ride-location-emit.ts`
- [ ] `client/src/lib/role-catalog-utils.ts`
- [ ] `client/src/lib/role-form-permissions.ts`
- [ ] `client/src/lib/stop-driver-offer-sw-alarm.ts`
- [ ] `client/src/lib/store-location-geocode.ts`
- [ ] `client/src/lib/summarize-route-label.ts`
- [ ] `client/src/lib/taxi-driver-storage.ts`
- [ ] `client/src/lib/taxi-offer-bell.ts`
- [ ] `client/src/lib/taxi-rider-storage.ts`
- [ ] `client/src/lib/taxi-rider-trip-log.ts`
- [ ] `client/src/lib/user-avatar.ts`
- [ ] `client/src/lib/user-permissions.ts`
- [ ] `client/src/lib/user-public-phone.ts`
- [ ] `client/src/lib/verify-return-path.ts`
- [ ] `client/src/pages/AccountRecoverySetup.tsx`
- [ ] `client/src/types/leaflet-rotate.d.ts`
- [ ] `shared/account-recovery.ts`
- [ ] `shared/admin-active-providers-directory.ts`  (lo usa el servidor)
- [ ] `shared/admin-audit-payment-meta.ts`  (lo usa el servidor)
- [ ] `shared/admin-user-registration.ts`  (lo usa el servidor)
- [ ] `shared/associate-dashboard-activity.ts`
- [ ] `shared/avatar-profile.ts`  (lo usa el servidor)
- [ ] `shared/become-driver-copy.ts`
- [ ] `shared/become-driver-eligibility.ts`
- [ ] `shared/booking-payment.ts`  (lo usa el servidor)
- [ ] `shared/catalog-category-utils.ts`  (lo usa el servidor)
- [ ] `shared/catalog-focus-form-copy.ts`
- [ ] `shared/catalog-service-visibility-policy.ts`  (lo usa el servidor)
- [ ] `shared/category-icon-image.ts`  (lo usa el servidor)
- [ ] `shared/central-active-service-for-central.ts`  (lo usa el servidor)
- [ ] `shared/central-affiliation.ts`  (lo usa el servidor)
- [ ] `shared/central-fleet.ts`  (lo usa el servidor)
- [ ] `shared/central-member.ts`  (lo usa el servidor)
- [ ] `shared/chat-notification-open.ts`  (lo usa el servidor)
- [ ] `shared/create-service-form-schema.ts`
- [ ] `shared/dashboard-activity-copy.ts`
- [ ] `shared/dashboard-activity-details.ts`
- [ ] `shared/default-subcategories.ts`  (lo usa el servidor)
- [ ] `shared/dispatch-company.ts`  (lo usa el servidor)
- [ ] `shared/ecuador-calendar.ts`  (lo usa el servidor)
- [ ] `shared/feature-flags.ts`  (lo usa el servidor)
- [ ] `shared/go-brands.ts`  (lo usa el servidor)
- [ ] `shared/go-cancellation-feedback.ts`  (lo usa el servidor)
- [ ] `shared/go-driver-offer-kind.ts`
- [ ] `shared/go-driver-subscription.ts`  (lo usa el servidor)
- [ ] `shared/go-negotiation-board-segments.ts`  (lo usa el servidor)
- [ ] `shared/go-public-user-stats.ts`  (lo usa el servidor)
- [ ] `shared/go-three-services-reminder-copy.ts`
- [ ] `shared/mobility-fare-quote.ts`  (lo usa el servidor)
- [ ] `shared/mobility-negotiation.ts`  (lo usa el servidor)
- [ ] `shared/mobility-ride-history.ts`  (lo usa el servidor)
- [ ] `shared/mobility-ui-labels.ts`  (lo usa el servidor)
- [ ] `shared/my-services-display-policy.ts`
- [ ] `shared/platform-commission.ts`  (lo usa el servidor)
- [ ] `shared/profanity-es.ts`  (lo usa el servidor)
- [ ] `shared/professional-listing-subscription.ts`  (lo usa el servidor)
- [ ] `shared/professional-verification.ts`  (lo usa el servidor)
- [ ] `shared/promotional-code-schema.ts`  (lo usa el servidor)
- [ ] `shared/promotional-code-utils.ts`  (lo usa el servidor)
- [ ] `shared/provider-categories.ts`  (lo usa el servidor)
- [ ] `shared/provider-category-membership.ts`  (lo usa el servidor)
- [ ] `shared/provider-go.ts`  (lo usa el servidor)
- [ ] `shared/provider-listing-owner-messages.ts`  (lo usa el servidor)
- [ ] `shared/provider-listing-subscription.ts`  (lo usa el servidor)
- [ ] `shared/provider-primary-catalog-service.ts`  (lo usa el servidor)
- [ ] `shared/provider-subscription-fee.ts`  (lo usa el servidor)
- [ ] `shared/provider-transport.ts`  (lo usa el servidor)
- [ ] `shared/public-promotional-notifications.ts`  (lo usa el servidor)
- [ ] `shared/public-service-price.ts`  (lo usa el servidor)
- [ ] `shared/role-definition.ts`  (lo usa el servidor)
- [ ] `shared/schema-applia.ts`  (lo usa el servidor)
- [ ] `shared/schema-reviews.ts`
- [ ] `shared/service-belongs-to-brand.ts`  (lo usa el servidor)
- [ ] `shared/settings-notification-urls.ts`  (lo usa el servidor)
- [ ] `shared/skills-schema.ts`  (lo usa el servidor)
- [ ] `shared/store-locations.ts`
- [ ] `shared/store-promotion-items.ts`
- [ ] `shared/store-promotion-pricing.ts`
- [ ] `shared/store-subscription-fee.ts`  (lo usa el servidor)
- [ ] `shared/store-subscription-payment.ts`  (lo usa el servidor)
- [ ] `shared/store-visibility.ts`  (lo usa el servidor)
- [ ] `shared/subcategory-lucide-picklist.ts`
- [ ] `shared/subcategory-monthly-demand.ts`  (lo usa el servidor)
- [ ] `shared/subscription-category-fees.ts`  (lo usa el servidor)
- [ ] `shared/subscription-invoice.ts`  (lo usa el servidor)
- [ ] `shared/support-chat.ts`
- [ ] `shared/support-contact.ts`
- [ ] `shared/vehicle-change-proposal.ts`  (lo usa el servidor)
- [ ] `shared/vehicle-schema.ts`  (lo usa el servidor)
- [ ] `shared/wallet-limits.ts`  (lo usa el servidor)
- [ ] `shared/wallet-notifications.ts`  (lo usa el servidor)

## Anexo B — Rutas del servidor que la tienda no llama

Cruce automático entre las rutas registradas y las URLs que usa el cliente. Revisar a mano las de `routes-stores.ts` y `routes-auth.ts`: algunas sí se usan con URLs armadas dinámicamente.

### `server/routes-applia.ts` (53)

- `GET /api/bookings/:id/chat-conversation`
- `GET /api/ratings/pending`
- `POST /api/ratings`
- `POST /api/bookings/:id/confirm-client`
- `POST /api/bookings/:id/acknowledge-pro-changes`
- `PATCH /api/bookings/:id/cost`
- `PATCH /api/bookings/:id/schedule`
- `GET /api/users/me/wallet`
- `GET /api/professional/stats`
- `PATCH /api/admin/wallet/transfers/:id`
- `GET /api/documents`
- `POST /api/documents`
- `DELETE /api/documents/:id`
- `GET /api/support/admin`
- `GET /api/conversations`
- `POST /api/conversations`
- `GET /api/conversations/:id/messages`
- `PATCH /api/conversations/:id/read`
- `POST /api/messages`
- `PATCH /api/messages/:id/read`
- `GET /api/users/me/role`
- `PATCH /api/users/me/role`
- `GET /api/reports/financial`
- `GET /api/reports/kpis`
- `POST /api/account-sync`
- `GET /api/account-sync/status`
- `GET /api/booking-statuses`
- `POST /api/booking-statuses`
- `PATCH /api/booking-statuses/:id`
- `DELETE /api/booking-statuses/:id`
- `GET /api/taxes`
- `POST /api/taxes`
- `PATCH /api/taxes/:id`
- `DELETE /api/taxes/:id`
- `POST /api/taxes/calculate`
- `GET /api/promotional-codes/public`
- `POST /api/promotional-codes/validate`
- `POST /api/promotional-codes/redeem`
- `GET /api/coupons`
- `POST /api/coupons`
- `POST /api/coupons/validate`
- `PATCH /api/coupons/:id`
- `DELETE /api/coupons/:id`
- `GET /api/services/:serviceId/addons`
- `POST /api/services/:serviceId/addons`
- `PATCH /api/addons/:id`
- `DELETE /api/addons/:id`
- `POST /api/bookings/calculate`
- `GET /api/bookings/:id/addons`
- `POST /api/bookings/:id/addons`
- `GET /api/config/banks`
- `POST /api/payments/voucher`
- `GET /api/payments/vouchers`

### `server/routes-admin.ts` (42)

- `GET /api/health`
- `GET /api/platform/pack-fares`
- `GET /api/platform/subscription-fees`
- `PATCH /api/admin/subscription-fees`
- `PATCH /api/admin/pack-fares`
- `GET /api/admin/verifying-status/pending`
- `GET /api/admin/audit-log`
- `GET /api/admin/account-change-requests/pending`
- `PATCH /api/admin/account-change-requests/:id`
- `PATCH /api/admin/verifying-status/:userId/identification`
- `PATCH /api/admin/verifying-status/:userId/transaction`
- `GET /api/admin/providers/with-services`
- `GET /api/admin/services/active`
- `GET /api/admin/service-brands`
- `POST /api/admin/catalog/seed-categories`
- `GET /api/admin/category-visibility/by-role`
- `PATCH /api/admin/category-visibility/by-role`
- `PATCH /api/admin/service-brands/:categoryId`
- `GET /api/admin/service-brands/:categoryId/providers`
- `PATCH /api/admin/providers/:providerId/services`
- `GET /api/admin/providers/:providerId/detail`
- `PATCH /api/admin/providers/:providerId/detail`
- `GET /api/admin/taxi/rides`
- `GET /api/admin/bookings`
- `PATCH /api/admin/bookings/:id`
- `GET /api/admin/conversations`
- `GET /api/admin/conversations/:id/messages`
- `PATCH /api/admin/withdrawals/:userId`
- `GET /api/admin/withdrawals/history`
- `GET /api/admin/dashboard-stats`
- `GET /api/admin/categories`
- `PATCH /api/admin/categories/:id`
- `POST /api/admin/subcategories`
- `PATCH /api/admin/subcategories/:id`
- `GET /api/admin/promotional-codes`
- `POST /api/admin/promotional-codes`
- `PATCH /api/admin/promotional-codes/:id`
- `DELETE /api/admin/promotional-codes/:id`
- `GET /api/admin/store-subscription-payments`
- `PATCH /api/admin/store-subscription-payments/:reportId`
- `GET /api/admin/go-cancellations`
- `POST /api/admin/go-cancellations/:id/review`

### `server/routes.ts` (30)

- `GET /api/vehiclesdb/makes`
- `GET /api/vehiclesdb/models`
- `GET /api/vehicle-years`
- `POST /api/go/panic`
- `POST /api/me/go-driver`
- `GET /api/me/central-affiliation-requests`
- `POST /api/me/central-affiliation/grant-data-sharing`
- `GET /api/me/professional-verification`
- `GET /api/me/verifying-status`
- `PATCH /api/me/professional-verification/image`
- `PATCH /api/me/professional-verification/credential`
- `POST /api/me/professional-verification/submit-prefund-dossier`
- `PATCH /api/me/professional-verification/payment`
- `GET /api/subcategories`
- `GET /api/provider-categories`
- `GET /api/provider-categories/availability`
- `GET /api/platform/category-visibility`
- `GET /api/providers/:providerId/completed-count`
- `GET /api/me/services`
- `PATCH /api/bookings/:id/schedule`
- `GET api.categories.list (api builder)`
- `GET api.categories.homeAssociateCounts (api builder)`
- `POST api.categories.monthlyPopularSubcategories (api builder)`
- `GET api.providers.list (api builder)`
- `GET api.providers.get (api builder)`
- `GET api.services.list (api builder)`
- `GET api.services.get (api builder)`
- `POST api.services.create (api builder)`
- `POST api.providers.create (api builder)`
- `PATCH api.bookings.updateStatus (api builder)`

### `server/mobility-rides.ts` (21)

- `GET /api/mobility/rides/history`
- `GET /api/mobility/driver/pending-offer`
- `POST /api/mobility/driver/classic-offer-poll`
- `GET /api/mobility/rides/negotiation-board`
- `GET /api/mobility/rides/market`
- `POST /api/mobility/rides/request`
- `POST /api/mobility/rides/:rideId/negotiation/driver-offer`
- `DELETE /api/mobility/rides/:rideId/negotiation/offers/:driverId`
- `POST /api/mobility/rides/:rideId/negotiation/decline-invite`
- `POST /api/mobility/rides/:rideId/negotiation/accept/:driverId`
- `POST /api/mobility/rides/:rideId/respond`
- `POST /api/mobility/rides/:rideId/market/accept`
- `POST /api/mobility/rides/:rideId/counteroffer`
- `POST /api/mobility/rides/:rideId/counteroffer/:driverId/accept`
- `POST /api/mobility/rides/:rideId/cancel`
- `POST /api/mobility/rides/:rideId/start`
- `POST /api/mobility/rides/:rideId/search-client`
- `POST /api/mobility/rides/:rideId/confirm-payment`
- `POST /api/mobility/rides/:rideId/complete`
- `POST /api/mobility/rides/:rideId/rate`
- `GET /api/mobility/rides/:rideId`

### `server/pack-rides.ts` (21)

- `GET /api/pack/driver/pending-offer`
- `POST /api/pack/driver/classic-offer-poll`
- `GET /api/pack/rides/negotiation-board`
- `GET /api/pack/rides/market`
- `POST /api/pack/rides/request`
- `POST /api/pack/rides/:rideId/negotiation/driver-offer`
- `DELETE /api/pack/rides/:rideId/negotiation/offers/:driverId`
- `POST /api/pack/rides/:rideId/negotiation/decline-invite`
- `POST /api/pack/rides/:rideId/negotiation/accept/:driverId`
- `POST /api/pack/rides/:rideId/respond`
- `POST /api/pack/rides/:rideId/market/accept`
- `POST /api/pack/rides/:rideId/counteroffer`
- `POST /api/pack/rides/:rideId/counteroffer/:driverId/accept`
- `POST /api/pack/rides/:rideId/driver-searching`
- `POST /api/pack/rides/:rideId/start`
- `POST /api/pack/rides/:rideId/driver-location`
- `POST /api/pack/rides/:rideId/confirm-payment`
- `POST /api/pack/rides/:rideId/complete`
- `POST /api/pack/rides/:rideId/cancel`
- `GET /api/pack/rides/:rideId`
- `POST /api/pack/driver/presence`

### `server/routes-central.ts` (18)

- `GET /api/dispatch-companies/options`
- `POST /api/central/setup-company`
- `GET /api/central/companies`
- `GET /api/central/me`
- `GET /api/central/fares`
- `PATCH /api/central/fares`
- `PATCH /api/central/service-map`
- `GET /api/central/fleet`
- `GET /api/central/fleet/all`
- `GET /api/central/taxi/rides`
- `GET /api/central/members`
- `PATCH /api/central/members/:userId`
- `POST /api/central/members`
- `GET /api/central/affiliation-requests`
- `GET /api/central/affiliation-requests/:id/applicant-preview`
- `POST /api/central/affiliation-requests/:id/request-data-access`
- `POST /api/central/affiliation-requests/:id/approve`
- `POST /api/central/affiliation-requests/:id/reject`

### `server/routes-paypal.ts` (9)

- `GET /api/store-payments/stripe/return`
- `POST /api/store-payments/stripe/webhook`
- `GET /api/store-payments/paypal/return`
- `GET /api/store-payments/paypal/cancel`
- `POST /api/paypal/create-order`
- `POST /api/paypal/capture-order`
- `GET /api/paypal/order/:orderId`
- `POST /api/paypal/refund`
- `GET /api/paypal/status/:bookingId`

### `server/routes-auth.ts` (6)

- `POST /api/me/account-change-requests`
- `GET /api/me/account-change-requests`
- `POST /api/auth/avatar`
- `POST /api/auth/resend-verification`
- `DELETE /api/auth/account`
- `POST /api/auth/seed-admin`

### `server/routes-reviews.ts` (6)

- `GET /api/reviews`
- `GET /api/reviews/stats/:targetType/:targetId`
- `POST /api/reviews`
- `POST /api/reviews/:id/response`
- `POST /api/reviews/:id/helpful`
- `DELETE /api/reviews/:id`

### `server/routes-stores.ts` (6)

- `GET /api/stores/:storeId/cart`
- `GET /api/stores/:storeId/orders`
- `POST /api/stores/:storeId/orders/:orderId/delivery-notifications/read`
- `GET /api/stores/:storeId/branch-chat`
- `POST /api/stores/:storeId/branch-chat/messages`
- `GET /api/stores/:storeId/staff`

### `server/routes-roles.ts` (5)

- `GET /api/roles`
- `GET /api/roles/:code`
- `POST /api/roles`
- `PATCH /api/roles/:code`
- `DELETE /api/roles/:code`

### `server/seo.ts` (3)

- `GET /.well-known/assetlinks.json`
- `GET /sitemap.xml`
- `GET /robots.txt`

### `server/routes-invoices.ts` (2)

- `POST /api/invoices/generate`
- `GET /api/invoices/:bookingId`
