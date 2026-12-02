/**
 * Rutas de administración (solo admin).
 * Rutas finas: validan entrada y delegan en servicios.
 * Usamos Router para /api/admin/users para que GET /:id y GET / no se pisen.
 */

import express, { type Express } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { authenticateJWT } from "./routes-auth";
import { registerProfessionRoutes } from "./professions";
import { requireAdminStaff, requireFullAdmin, requireStaffFromDb } from "./middleware-roles";
import { adminUserRegistrationService, userService } from "./services";
import { appliaStorage } from "./storage-applia";
import { maybeVerifyProfessional } from "./maybe-verify-professional";
import { catalogService, promotionalCodeService } from "./services";
import {
  PromotionalCodeConflictError,
  PromotionalCodeLockedError,
  PromotionalCodeNotFoundError,
} from "./services/promotional-code.service";
import { createPromotionalCodeSchema, updatePromotionalCodeSchema } from "@shared/promotional-code-schema";
import { getFullAdminUsers } from "./staff-users";
import { getIO, sendNotificationToAdmins } from "./socket";
import { applyServiceBookingChatLifecycle } from "./service-booking-chat";
import { notificationService } from "./services/notification.service";
import { getPlatformCommissionRate, setPlatformCommissionRate } from "./platform-commission-rate";
import { getMobilityFares, setMobilityFares } from "./mobility-fares";
import { getPackFares, setPackFares } from "./pack-fares";
import { listTaxiActiveRidesForAdmin } from "./mobility-rides";
import {
  countMobilityRideHistoryByOutcome,
  listMobilityRideHistoryForAdmin,
} from "./mobility-ride-history-store";
import { mobilityHistoryAdminBucket } from "@shared/mobility-ride-history";
import { categoryIconUrlLooksLikePng } from "@shared/category-icon-image";
import { getSubscriptionFeesByCategorySlug, setSubscriptionFeesByCategorySlug } from "./subscription-fees";
import { commissionDisplayPercents } from "@shared/platform-commission";
import { getDashboardStatsRange, type AdminDashboardStatsPreset } from "./admin-dashboard-stats";
import {
  DEFAULT_CATEGORIES,
  getCategoryDisplayName,
  isMobilityGoDriverVehicleCategorySlug,
  isRetiredProviderCategorySlug,
} from "@shared/default-categories";
import { SETTINGS_URL_AFTER_VEHICLE_CHANGE_RESOLVED } from "@shared/settings-notification-urls";
import { applyRoleChangeSideEffects } from "./role-change-notify";
import { SUPPRESS_APPLIA_WALLET_FLOW_NOTIFICATIONS } from "@shared/wallet-notifications";
import {
  getHiddenCategorySlugs,
  getHiddenCategorySlugsByRole,
  getHiddenCategorySlugsForRole,
  setHiddenCategorySlugs,
  setHiddenCategorySlugsForRole,
} from "./category-visibility";
import admin from "firebase-admin";
import { getFirestore, FIRESTORE_COLLECTIONS } from "./firebase-admin";
import { isFullAdmin } from "@shared/roles";
import {
  extendVisibilitySubscriptionEndsAtByMonths,
  parseVisibilitySubscriptionEndMs,
  listingSubscriptionDaysRemaining,
} from "@shared/professional-listing-subscription";
import { isAssociateOnboardingDossierComplete } from "@shared/professional-verification";
import { vehicleChangeProposalSchema } from "@shared/vehicle-change-proposal";
import { serviceBelongsToBrand } from "@shared/service-belongs-to-brand";
import {
  buildAdminActiveProviderDirectory,
  type AdminActiveProviderFlatInput,
} from "@shared/admin-active-providers-directory";
import { buildMobilityCategoryApprovalPatch } from "@shared/provider-category-membership";
import { insertProviderVehicleSchema } from "@shared/vehicle-schema";
import { buildSubscriptionPaymentAuditMeta } from "@shared/admin-audit-payment-meta";
import {
  listStoreSubscriptionPaymentsForAdmin,
  reviewStoreSubscriptionPayment,
} from "./store-subscription-payments";
import { storeSubscriptionPaymentReviewSchema } from "@shared/store-subscription-payment";
import {
  listGoCancellationFeedbackForAdmin,
  reviewGoCancellationFeedback,
} from "./go-cancellation-feedback-store";

/** Lista servicios para el panel admin (incluye proveedores no verificados; el catálogo público los excluye). */
async function adminListAllServices() {
  return appliaStorage.getAllServices(undefined, undefined, undefined, undefined, true);
}

type AdminAuditAction =
  | "subscription_payment_approved"
  | "subscription_payment_rejected"
  | "associate_onboarding_approved"
  | "associate_onboarding_rejected"
  | "account_change_request_approved"
  | "account_change_request_rejected";

/** Cuando no hay Firestore, el historial de auditoría vive en memoria (reinicia al reiniciar el servidor). */
const ADMIN_AUDIT_MEMORY_MAX = 200;
const adminAuditMemoryLog: Array<{
  id: string;
  action: AdminAuditAction;
  adminUserId: string;
  affectedUserId: string;
  meta: Record<string, unknown> | null;
  createdAt: Date;
}> = [];

async function createAdminAuditEvent(args: {
  action: AdminAuditAction;
  adminUserId: string;
  affectedUserId: string;
  meta?: Record<string, unknown>;
}) {
  const meta = args.meta ?? null;
  const createdAt = new Date();
  try {
    const db = getFirestore();
    if (db) {
      await db.collection(FIRESTORE_COLLECTIONS.ADMIN_AUDIT_LOG).add({
        action: args.action,
        adminUserId: args.adminUserId,
        affectedUserId: args.affectedUserId,
        meta,
        createdAt,
      });
      return;
    }
    adminAuditMemoryLog.unshift({
      id: `m_${randomUUID()}`,
      action: args.action,
      adminUserId: args.adminUserId,
      affectedUserId: args.affectedUserId,
      meta,
      createdAt,
    });
    while (adminAuditMemoryLog.length > ADMIN_AUDIT_MEMORY_MAX) {
      adminAuditMemoryLog.pop();
    }
  } catch (e) {
    console.error("[admin-audit] Error:", e);
  }
}

const updateUserSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  email: z.string().email().optional(),
  phone: z.string().max(50).optional(),
  role: z.string().min(1).max(50).optional(),
  newPassword: z.string().min(6).max(100).optional(),
});

/** Serializa `createdAt` del historial admin (Firestore Timestamp, Date, ISO, {seconds}) a ISO para JSON. */
function serializeAdminAuditCreatedAt(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === "object" && "toDate" in value && typeof (value as { toDate: () => Date }).toDate === "function") {
    const d = (value as { toDate: () => Date }).toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
  }
  if (typeof value === "object" && value !== null) {
    const o = value as Record<string, unknown>;
    const sec = o.seconds ?? o._seconds;
    if (typeof sec === "number" && !Number.isNaN(sec)) {
      const d = new Date(sec * 1000 + (typeof o.nanoseconds === "number" ? o.nanoseconds / 1e6 : 0));
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    if (typeof o.toMillis === "function") {
      const d = new Date((o.toMillis as () => number)());
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
  }
  return null;
}

/** Límite `YYYY-MM-DD` como inicio/fin de día UTC (intervalo inclusivo en `to`). */
function utcDayBounds(ymd: string): { start: Date; end: Date } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    throw new Error("invalid_date");
  }
  const start = new Date(`${ymd}T00:00:00.000Z`);
  const end = new Date(`${ymd}T23:59:59.999Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new Error("invalid_date");
  return { start, end };
}

/** Serializa a objeto plano para JSON (p. ej. Timestamp de Firestore → ISO string). */
function toPlainUser(obj: unknown): Record<string, unknown> {
  if (obj === null || typeof obj !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "password") continue;
    if (v && typeof v === "object" && "toDate" in v && typeof (v as { toDate: () => Date }).toDate === "function") {
      out[k] = (v as { toDate: () => Date }).toDate().toISOString();
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

const platformCommissionPatchSchema = z.object({
  /** Porcentaje que retiene la plataforma (1–50). */
  platformPercent: z.number().min(1).max(50),
});

export function registerAdminRoutes(app: Express): void {
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, message: "API OK" });
  });

  /** Lectura pública de la tasa actual (UI asociado / admin). */
  app.get("/api/platform/commission-rate", async (_req, res) => {
    try {
      const commissionRate = await getPlatformCommissionRate();
      const { platformPercent, providerPercent } = commissionDisplayPercents(commissionRate);
      res.json({ commissionRate, platformPercent, providerPercent });
    } catch (e) {
      console.error("[platform-commission-rate] GET", e);
      res.status(500).json({ message: "Error al leer comisión" });
    }
  });

  /** Lectura pública de tarifas Transporte / envíos (UI). */
  app.get("/api/platform/mobility-fares", async (_req, res) => {
    try {
      const fares = await getMobilityFares();
      return res.json({ fares });
    } catch (e) {
      console.error("[mobility-fares] GET", e);
      return res.status(500).json({ message: "Error al leer tarifas" });
    }
  });

  /** Lectura pública de tarifas envíos (UI). */
  app.get("/api/platform/pack-fares", async (_req, res) => {
    try {
      const fares = await getPackFares();
      return res.json({ fares });
    } catch (e) {
      console.error("[pack-fares] GET", e);
      return res.status(500).json({ message: "Error al leer tarifas" });
    }
  });

  /** Lectura pública de mensualidad por categoría (UI pago/renovación). */
  app.get("/api/platform/subscription-fees", async (_req, res) => {
    try {
      const feesBySlug = await getSubscriptionFeesByCategorySlug();
      return res.json({ feesBySlug });
    } catch (e) {
      console.error("[subscription-fees] GET", e);
      return res.status(500).json({ message: "Error al leer mensualidades" });
    }
  });

  /** Solo administrador completo: actualizar porcentaje de comisión de plataforma. */
  app.patch(
    "/api/admin/platform-commission-rate",
    authenticateJWT,
    requireFullAdmin,
    async (req, res) => {
      try {
        const parsed = platformCommissionPatchSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ message: "Datos inválidos", errors: parsed.error.flatten() });
        }
        const rate = parsed.data.platformPercent / 100;
        const commissionRate = await setPlatformCommissionRate(rate);
        const { platformPercent, providerPercent } = commissionDisplayPercents(commissionRate);
        res.json({ commissionRate, platformPercent, providerPercent });
      } catch (e) {
        console.error("[platform-commission-rate] PATCH", e);
        res.status(500).json({ message: "Error al guardar comisión" });
      }
    },
  );

  const mobilityFaresPatchSchema = z.object({
    fares: z.object({
      moto: z.object({ baseUsd: z.number().min(0).max(100), perKmUsd: z.number().min(0).max(20) }),
      auto: z.object({
        baseDayUsd: z.number().min(0).max(100),
        baseNightUsd: z.number().min(0).max(100),
        perKmUsd: z.number().min(0).max(20),
        petExtraUsd: z.number().min(0).max(50),
      }),
      camioneta: z.object({ baseUsd: z.number().min(0).max(500), perKmUsd: z.number().min(0).max(50), petExtraUsd: z.number().min(0).max(50) }),
    }),
  });

  app.patch("/api/admin/mobility-fares", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const parsed = mobilityFaresPatchSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Datos inválidos", errors: parsed.error.flatten() });
      const saved = await setMobilityFares(parsed.data.fares);
      return res.json({ fares: saved });
    } catch (e) {
      console.error("[mobility-fares] PATCH", e);
      return res.status(500).json({ message: "Error al guardar tarifas" });
    }
  });

  const subscriptionFeesPatchSchema = z.object({
    feesBySlug: z.record(z.string().min(1).max(80), z.number().min(0).max(10_000)),
  });

  app.patch("/api/admin/subscription-fees", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const parsed = subscriptionFeesPatchSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Datos inválidos", errors: parsed.error.flatten() });
      const saved = await setSubscriptionFeesByCategorySlug(parsed.data.feesBySlug);
      return res.json({ feesBySlug: saved });
    } catch (e) {
      console.error("[subscription-fees] PATCH", e);
      return res.status(500).json({ message: "Error al guardar mensualidades" });
    }
  });

  const packFaresPatchSchema = z.object({
    fares: z.object({
      moto: z.object({ baseUsd: z.number().min(0).max(100), perKmUsd: z.number().min(0).max(20) }),
      auto: z.object({ baseUsd: z.number().min(0).max(200), perKmUsd: z.number().min(0).max(50) }),
      camioneta: z.object({ baseUsd: z.number().min(0).max(500), perKmUsd: z.number().min(0).max(80) }),
    }),
  });

  app.patch("/api/admin/pack-fares", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const parsed = packFaresPatchSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Datos inválidos", errors: parsed.error.flatten() });
      const saved = await setPackFares(parsed.data.fares);
      return res.json({ fares: saved });
    } catch (e) {
      console.error("[pack-fares] PATCH", e);
      return res.status(500).json({ message: "Error al guardar tarifas" });
    }
  });

  const adminUsersRouter = express.Router({ mergeParams: true });

  /** POST /api/admin/users — Crear usuario (staff; central y roles admin solo administrador completo). */
  adminUsersRouter.post("/", async (req, res) => {
    try {
      const creatorRole = String((req as { user?: { role?: string } }).user?.role ?? "");
      const created = await adminUserRegistrationService.createUser(req.body, creatorRole);
      return res.status(201).json(toPlainUser(created));
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Datos inválidos", errors: error.errors });
      }
      if (error instanceof Error) {
        const status = (error as Error & { statusCode?: number }).statusCode;
        const field = (error as Error & { field?: string }).field;
        if (status === 409) {
          return res.status(409).json({ message: error.message, field });
        }
        if (status === 400) {
          return res.status(400).json({ message: error.message, field });
        }
        if (error.message.includes("Solo el administrador") || error.message.includes("administración")) {
          return res.status(403).json({ message: error.message });
        }
      }
      console.error("Error creating user:", error);
      return res.status(500).json({ message: "Error al crear usuario" });
    }
  });

  /** GET /api/admin/users — Listado con paginación y filtros. (Antes que /:id para no capturar "users" como id.) */
  adminUsersRouter.get("/", async (req, res) => {
    try {
      const page = Math.max(1, parseInt(String(req.query.page), 10) || 1);
      const limit = Math.min(500, Math.max(1, parseInt(String(req.query.limit), 10) || 10));
      const role = (req.query.role as string)?.trim() || undefined;
      const name = (req.query.name as string)?.trim() || undefined;
      const email = (req.query.email as string)?.trim() || undefined;
      const lastName = (req.query.lastName as string)?.trim() || undefined;
      const search = (req.query.search as string)?.trim() || undefined;
      const result = await userService.getUsers({
        role,
        name,
        email,
        lastName,
        search,
        page,
        limit,
      });
      return res.status(200).json(result);
    } catch (error) {
      console.error("Error listing users:", error);
      return res.status(500).json({ message: "Error al listar usuarios" });
    }
  });

  /** GET /api/admin/users/:id — Un usuario por ID (sin contraseña). Incluye providerId si es asociado. */
  adminUsersRouter.get("/:id", async (req, res) => {
    try {
      const id = req.params.id;
      const user = await userService.getUserByIdSafe(id);
      if (!user) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }
      const provider = await catalogService.getProviderByUserId(id);
      const providerId = (provider as { id?: number } | undefined)?.id;
      return res.status(200).json({
        ...toPlainUser(user),
        providerId: typeof providerId === "number" && providerId > 0 ? providerId : null,
      });
    } catch (error) {
      console.error("Error fetching user:", error);
      return res.status(500).json({ message: "Error al obtener usuario" });
    }
  });

  /** PATCH /api/admin/users/:id — Actualizar usuario. */
  adminUsersRouter.patch("/:id", async (req, res) => {
    try {
      const id = req.params.id;
      const existing = await userService.getUserById(id);
      if (!existing) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }
      const data = updateUserSchema.parse(req.body);
      const update: Record<string, unknown> = {};
      if (data.name !== undefined) update.name = data.name.trim();
      if (data.lastName !== undefined) update.lastName = data.lastName.trim();
      if (data.email !== undefined) update.email = data.email.trim();
      if (data.phone !== undefined) update.phone = data.phone?.trim() ?? null;
      const previousRole = String((existing as { role?: string }).role ?? "");
      let roleChanged = false;
      if (data.role !== undefined) {
        const newRole = data.role.trim();
        update.role = newRole;
        roleChanged = newRole !== previousRole;
        if (newRole === "professional" && previousRole !== "professional") {
          update.acceptedProviderTermsOfUse = false;
        }
      }
      if (Object.keys(update).length > 0) {
        await userService.updateUser(id, update);
      }
      if (roleChanged && data.role !== undefined) {
        await applyRoleChangeSideEffects(id, previousRole, data.role.trim());
      }
      if (data.newPassword) {
        const hashed = await bcrypt.hash(data.newPassword, 10);
        await appliaStorage.updateUserPassword(id, hashed);
      }
      const updated = await userService.getUserByIdSafe(id);
      return res.status(200).json(toPlainUser(updated ?? {}));
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Datos inválidos", errors: error.errors });
      }
      console.error("Error updating user:", error);
      return res.status(500).json({ message: "Error al actualizar usuario" });
    }
  });

  app.use("/api/admin/users", authenticateJWT, requireStaffFromDb, adminUsersRouter);
  registerProfessionRoutes(app);

  /**
   * VERIFICACIÓN DE ASOCIADOS
   * verificación_status/pending + aprobar/rechazar
   */
  app.get("/api/admin/verifying-status/pending", authenticateJWT, requireFullAdmin, async (_req, res) => {
    try {
      const pending = await appliaStorage.getPendingVerifyingStatuses();
      // Filtro por rol (si en el futuro un rol no-admin ve esta vista):
      // ocultar solicitudes de marcas que ese rol no puede ver.
      // Importante: NO aplicamos "hiddenSlugs" global aquí; solo reglas por rol (admin siempre ve todo).
      const reqRole = String((_req as any)?.user?.role ?? "");
      const hiddenByRole = reqRole && reqRole !== "admin" ? await getHiddenCategorySlugsByRole() : {};
      const hiddenSlugs = new Set(reqRole && reqRole !== "admin" ? (hiddenByRole[reqRole] ?? []) : []);
      const categories = await appliaStorage.getCategories();
      const catById = new Map<number, any>();
      for (const c of categories ?? []) {
        const id = Number((c as any)?.id);
        if (Number.isFinite(id)) catById.set(id, c);
      }

      const items: Array<{
        userId: string;
        name: string;
        email?: string | null;
        avatar?: string | null;
        requestType?: "onboarding" | "renewal";
        user_identification?: string | null;
        professionalCredentialUrl?: string | null;
        identification_verified: "pending" | "verified" | "rejected";
        transacction_date: string | null;
        transacction_verified: "pending" | "verified" | "rejected";
        transacction_code?: string | null;
        /** Slug de categoría del proveedor (p. ej. `transport` = Transporte). */
        providerCategorySlug?: string | null;
        /** ISO fin de suscripción vigente (si existe). */
        visibilitySubscriptionEndsAt?: string | null;
        /** Suscripción: meses y monto del comprobante (si existe). */
        subscriptionMonths?: number | null;
        subscriptionMonthlyUsd?: number | null;
        subscriptionTotalUsd?: number | null;
        promotionalCode?: string | null;
        promotionalDiscountPercent?: number | null;
        subscriptionOriginalTotalUsd?: number | null;
        subscriptionDiscountedTotalUsd?: number | null;
        /** true si canjeó meses gratis antes de tener expediente completo para el admin. */
        prefundPromoAwaitingDossier?: boolean;
        prefundPromoCode?: string | null;
        prefundPromoMonths?: number | null;
      }> = [];

      for (const st of pending ?? []) {
        const userId = String((st as any).user ?? "");
        if (!userId) continue;

        const provider = await appliaStorage.getProviderByUserId(userId);
        const providerEndsAtRaw = (provider as any)?.visibilitySubscriptionEndsAt;
        const providerEndsAtIso = (() => {
          const ms = parseVisibilitySubscriptionEndMs(providerEndsAtRaw);
          return ms == null ? null : new Date(ms).toISOString();
        })();
        const catId = Number((provider as any)?.categoryId);
        const slugFromId =
          Number.isFinite(catId) && catId > 0 ? String((catById.get(catId) as any)?.slug ?? "") : "";
        const providerCategorySlug =
          (slugFromId || String((provider as any)?.category ?? "").trim()) || null;

        // Filtrar por marca del proveedor (Delivery / Pedidos / Taxi, etc.) si aplica al rol.
        if (hiddenSlugs.size > 0) {
          if (providerCategorySlug && hiddenSlugs.has(providerCategorySlug)) continue;
        }

        const user = (await appliaStorage.getUserById(userId)) as any;
        const name =
          (user?.name ?? [user?.firstName ?? "", user?.lastName ?? ""].filter(Boolean).join(" ").trim()) ||
          user?.email ||
          "Usuario";
        const email = user?.email ?? null;
        const avatar = user?.avatar ?? null;
        const user_identification = user?.user_identification ?? null;

        const profVer = await appliaStorage.getProfessionalVerificationByUserId(userId);
        const transacction_code = profVer?.transferReceiptCode ?? null;
        const subscriptionMonths =
          typeof (profVer as any)?.subscriptionMonths === "number" && Number.isFinite((profVer as any).subscriptionMonths)
            ? Math.max(1, Math.min(12, Math.trunc((profVer as any).subscriptionMonths)))
            : null;
        const subscriptionMonthlyUsd =
          typeof (profVer as any)?.subscriptionMonthlyUsd === "number" && Number.isFinite((profVer as any).subscriptionMonthlyUsd)
            ? Math.max(0, Number((profVer as any).subscriptionMonthlyUsd))
            : null;
        const promotionalCode =
          typeof (profVer as any)?.promotionalCode === "string" ? String((profVer as any).promotionalCode).trim() : null;
        const promotionalDiscountPercent =
          typeof (profVer as any)?.promotionalDiscountPercent === "number" &&
          Number.isFinite((profVer as any).promotionalDiscountPercent)
            ? Number((profVer as any).promotionalDiscountPercent)
            : null;
        const subscriptionOriginalTotalUsd =
          typeof (profVer as any)?.subscriptionOriginalTotalUsd === "number" &&
          Number.isFinite((profVer as any).subscriptionOriginalTotalUsd)
            ? Number((profVer as any).subscriptionOriginalTotalUsd)
            : null;
        const subscriptionDiscountedTotalUsd =
          typeof (profVer as any)?.subscriptionDiscountedTotalUsd === "number" &&
          Number.isFinite((profVer as any).subscriptionDiscountedTotalUsd)
            ? Number((profVer as any).subscriptionDiscountedTotalUsd)
            : null;
        const subscriptionTotalUsd =
          subscriptionDiscountedTotalUsd != null
            ? subscriptionDiscountedTotalUsd
            : subscriptionMonths != null && subscriptionMonthlyUsd != null
              ? Math.round(subscriptionMonths * subscriptionMonthlyUsd * 100) / 100
              : null;
        const storedType = (st as any)?.requestType as ("onboarding" | "renewal" | undefined);
        const inferredType =
          storedType ??
          ((provider as any)?.isVerified === true && (st as any)?.transacction_verified === "pending" && (st as any)?.identification_verified !== "pending"
            ? "renewal"
            : "onboarding");

        const isRenewalProvider = (provider as any)?.isVerified === true;
        const prefundAwaiting =
          (st as { prefundPromoAwaitingDossier?: boolean }).prefundPromoAwaitingDossier === true;
        if (!isRenewalProvider && !isAssociateOnboardingDossierComplete(profVer) && !prefundAwaiting) {
          continue;
        }

        const prefundCode =
          typeof (st as { prefundPromoCode?: string }).prefundPromoCode === "string"
            ? String((st as { prefundPromoCode?: string }).prefundPromoCode).trim()
            : null;
        const rawPrefundMonths = (st as { prefundPromoMonths?: unknown }).prefundPromoMonths;
        const prefundMonths =
          typeof rawPrefundMonths === "number" && Number.isFinite(rawPrefundMonths)
            ? Math.max(1, Math.min(12, Math.trunc(rawPrefundMonths)))
            : null;
        items.push({
          userId,
          name,
          email,
          avatar,
          requestType: inferredType,
          user_identification,
          professionalCredentialUrl: profVer?.professionalCredentialUrl ?? null,
          identification_verified: (st.identification_verified as any) ?? "rejected",
          transacction_date: st.transacction_date ?? null,
          transacction_verified: (st.transacction_verified as any) ?? "rejected",
          transacction_code,
          providerCategorySlug,
          visibilitySubscriptionEndsAt: providerEndsAtIso,
          subscriptionMonths,
          subscriptionMonthlyUsd,
          subscriptionTotalUsd,
          promotionalCode: promotionalCode || null,
          promotionalDiscountPercent,
          subscriptionOriginalTotalUsd,
          subscriptionDiscountedTotalUsd,
          prefundPromoAwaitingDossier: prefundAwaiting,
          prefundPromoCode: prefundCode || null,
          prefundPromoMonths: prefundMonths,
        });
      }

      return res.status(200).json({ items, total: items.length });
    } catch (error) {
      console.error("Error listing verifying_status pending:", error);
      return res.status(500).json({ message: "Error al listar asociados" });
    }
  });

  app.get("/api/admin/audit-log", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const dateRe = /^\d{4}-\d{2}-\d{2}$/;
      const fromQ = String(req.query?.from ?? "").trim();
      const toQ = String(req.query?.to ?? "").trim();
      if (fromQ && !dateRe.test(fromQ)) {
        return res.status(400).json({ message: "Parámetro 'from' debe ser YYYY-MM-DD." });
      }
      if (toQ && !dateRe.test(toQ)) {
        return res.status(400).json({ message: "Parámetro 'to' debe ser YYYY-MM-DD." });
      }
      if (fromQ && toQ && fromQ > toQ) {
        return res.status(400).json({ message: "'from' no puede ser posterior a 'to'." });
      }

      const hasRange = Boolean(fromQ || toQ);
      let rangeStart: Date;
      let rangeEnd: Date;
      try {
        rangeStart = fromQ ? utcDayBounds(fromQ).start : new Date(0);
        rangeEnd = toQ ? utcDayBounds(toQ).end : new Date(8640000000000000);
      } catch {
        return res.status(400).json({ message: "Fechas inválidas." });
      }

      const limRaw = Number(req.query?.limit ?? (hasRange ? 300 : 80));
      const limitCap = hasRange ? 500 : 200;
      const limit = Number.isFinite(limRaw) ? Math.max(1, Math.min(limitCap, limRaw)) : hasRange ? 300 : 80;

      const db = getFirestore();
      let rawItems: any[];

      if (db) {
        const col = db.collection(FIRESTORE_COLLECTIONS.ADMIN_AUDIT_LOG);
        let snap;
        if (hasRange) {
          const ft = admin.firestore.Timestamp.fromDate(rangeStart);
          const tt = admin.firestore.Timestamp.fromDate(rangeEnd);
          snap = await col.where("createdAt", ">=", ft).where("createdAt", "<=", tt).orderBy("createdAt", "desc").limit(limit).get();
        } else {
          snap = await col.orderBy("createdAt", "desc").limit(limit).get();
        }
        rawItems = snap.docs.map((d: { id: string; data: () => Record<string, unknown> }) => ({
          id: d.id,
          ...d.data(),
        }));
      } else {
        const filtered = hasRange
          ? adminAuditMemoryLog.filter((row) => {
              const t =
                row.createdAt instanceof Date
                  ? row.createdAt.getTime()
                  : new Date(row.createdAt as unknown as string).getTime();
              return t >= rangeStart.getTime() && t <= rangeEnd.getTime();
            })
          : adminAuditMemoryLog;
        rawItems = filtered.slice(0, limit).map((row) => ({
          id: row.id,
          action: row.action,
          adminUserId: row.adminUserId,
          affectedUserId: row.affectedUserId,
          meta: row.meta,
          createdAt: row.createdAt,
        }));
      }

      const uniqueAdminIds = Array.from(
        new Set(rawItems.map((it) => String(it.adminUserId ?? "").trim()).filter(Boolean)),
      );
      const uniqueAffectedIds = Array.from(
        new Set(rawItems.map((it) => String(it.affectedUserId ?? "").trim()).filter(Boolean)),
      );
      const adminById = new Map<string, { id: string; name: string; email: string | null }>();
      await Promise.all(
        uniqueAdminIds.map(async (id) => {
          try {
            const u = (await appliaStorage.getUserById(id)) as any;
            const name =
              (u?.name ?? [u?.firstName ?? "", u?.lastName ?? ""].filter(Boolean).join(" ").trim()) ||
              u?.email ||
              id;
            const email = u?.email ?? null;
            adminById.set(id, { id, name, email });
          } catch {
            adminById.set(id, { id, name: id, email: null });
          }
        }),
      );

      const affectedById = new Map<string, { id: string; name: string; email: string | null }>();
      await Promise.all(
        uniqueAffectedIds.map(async (id) => {
          try {
            const u = (await appliaStorage.getUserById(id)) as any;
            const name =
              (u?.name ?? [u?.firstName ?? "", u?.lastName ?? ""].filter(Boolean).join(" ").trim()) ||
              u?.email ||
              id;
            const email = u?.email ?? null;
            affectedById.set(id, { id, name, email });
          } catch {
            affectedById.set(id, { id, name: id, email: null });
          }
        }),
      );

      const items = rawItems.map((it) => {
        const admin = adminById.get(String(it.adminUserId ?? "").trim()) ?? null;
        const affected = affectedById.get(String(it.affectedUserId ?? "").trim()) ?? null;
        const createdAtIso = serializeAdminAuditCreatedAt(it.createdAt);
        return {
          ...it,
          createdAt: createdAtIso,
          adminName: admin?.name ?? null,
          adminEmail: admin?.email ?? null,
          affectedUserName: affected?.name ?? null,
          affectedUserEmail: affected?.email ?? null,
        };
      });

      return res.json({ items, total: items.length, from: fromQ || null, to: toQ || null });
    } catch (e) {
      console.error("Error listing admin audit log:", e);
      return res.status(500).json({ message: "Error al listar historial" });
    }
  });

  // GET /api/admin/account-change-requests/pending - Peticiones pendientes (correo/nombre/teléfono)
  app.get("/api/admin/account-change-requests/pending", authenticateJWT, requireFullAdmin, async (_req: any, res) => {
    try {
      const pending = await appliaStorage.getPendingAccountChangeRequests();
      const enriched: any[] = [];
      for (const r of pending ?? []) {
        const uid = String((r as any).userId ?? "");
        const u = (await appliaStorage.getUserById(uid, true)) as any;
        enriched.push({
          ...r,
          user: u
            ? {
                id: u.id,
                name: u.name,
                lastName: u.lastName,
                email: u.email,
                phone: u.phone,
                role: u.role,
              }
            : null,
        });
      }
      return res.json({ requests: enriched });
    } catch (e) {
      console.error("Error listing account change requests:", e);
      return res.status(500).json({ message: "Error interno del servidor" });
    }
  });

  // PATCH /api/admin/account-change-requests/:id - Aprobar/Rechazar
  app.patch("/api/admin/account-change-requests/:id", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ message: "id inválido" });
      const schema = z.object({
        action: z.enum(["approve", "reject"]),
        reason: z.string().trim().min(3).max(600).optional(),
      });
      const body = schema.parse(req.body);

      const rejectReason = body.action === "reject" ? String(body.reason ?? "").trim() : "";
      if (body.action === "reject" && rejectReason.length < 3) {
        return res.status(400).json({ message: "Debes indicar el motivo del rechazo." });
      }

      const pendingList = await appliaStorage.getPendingAccountChangeRequests();
      const pendingRow = (pendingList as any[]).find((r) => Number(r?.id) === id) ?? null;
      if (!pendingRow) return res.status(404).json({ message: "Petición no encontrada o ya resuelta" });

      const fieldEarly = String((pendingRow as any)?.field ?? "");
      let parsedVehicleProposal: import("@shared/vehicle-change-proposal").VehicleChangeProposal | null = null;
      if (body.action === "approve" && fieldEarly === "vehicle") {
        const parsed = vehicleChangeProposalSchema.safeParse((pendingRow as any)?.proposal);
        if (!parsed.success) {
          return res.status(400).json({ message: "Propuesta de vehículo inválida", errors: parsed.error.flatten() });
        }
        const userIdEarly = String((pendingRow as any)?.userId ?? "");
        const provider = await catalogService.getProviderByUserId(userIdEarly);
        if (!provider) {
          return res.status(400).json({ message: "El usuario no tiene perfil de asociado." });
        }
        const categories = await catalogService.getCategories();
        const cat = categories.find((c) => c.id === parsed.data.categoryId);
        const slug = String((cat as { slug?: string })?.slug ?? "");
        if (!isMobilityGoDriverVehicleCategorySlug(slug)) {
          return res.status(400).json({ message: "La categoría debe ser taxi o delivery." });
        }
        parsedVehicleProposal = parsed.data;
      }

      const resolved = await appliaStorage.resolveAccountChangeRequest({
        id,
        action: body.action,
        adminUserId: String(req.user.id),
      });

      // --- Auditoría ---
      try {
        const userId = String((resolved as any)?.userId ?? "");
        if (userId) {
          await createAdminAuditEvent({
            action: body.action === "approve" ? "account_change_request_approved" : "account_change_request_rejected",
            adminUserId: String(req.user?.id ?? ""),
            affectedUserId: userId,
            meta: {
              requestId: id,
              field: String((resolved as any)?.field ?? ""),
              ...(body.action === "reject" ? { reason: rejectReason } : null),
            },
          });
        }
      } catch {
        /* ignore */
      }

      const userId = String((resolved as any)?.userId ?? "");
      const field = String((resolved as any)?.field ?? "");
      const allowed = field === "email" || field === "name" || field === "phone";
      const allowedRecoveryQuestions = field === "recovery_questions";
      const allowedVehicle = field === "vehicle";

      const accountFieldLabelEs = (f: string) =>
        f === "email"
          ? "correo"
          : f === "name"
            ? "nombre"
            : f === "phone"
              ? "teléfono"
              : f === "vehicle"
                ? "vehículo"
                : f === "recovery_questions"
                  ? "preguntas de recuperación"
                  : "perfil";
      const capLabel = (f: string) => {
        const s = accountFieldLabelEs(f);
        return s.charAt(0).toUpperCase() + s.slice(1);
      };

      // Notificar y habilitar reconfiguración de preguntas de recuperación
      if (userId && allowedRecoveryQuestions && body.action === "approve") {
        const u = (await appliaStorage.getUserById(userId, true)) as any;
        const current = u ?? {};
        const grants = (current.profileEditGrants ?? {}) as Record<string, boolean>;
        const next = { ...grants, recoveryQuestions: true };
        await appliaStorage.updateUser(userId, { profileEditGrants: next } as any);

        const title = "Preguntas de recuperación: aprobado";
        const bodyText = "Ya puedes actualizar tus preguntas de seguridad en Configuración o desde esta notificación.";
        const notifData = { field: "recovery_questions", url: "/account-recovery/setup?reconfigure=1", message: bodyText, title };
        const created = await appliaStorage.createNotification({
          userId,
          type: "account_change_request_approved",
          data: notifData,
        });

        const io = getIO();
        if (io) {
          io.to(`user:${userId}`).emit("notification", {
            id: (created as any)?.id,
            type: "account_change_request_approved",
            title,
            body: bodyText,
            data: notifData,
          });
        }
        void notificationService
          .sendPushToUser(userId, {
            title,
            body: bodyText,
            data: { url: "/account-recovery/setup?reconfigure=1" },
          })
          .catch((err) => console.error("[push-account-change] recovery_questions:", err));
      }

      if (userId && allowedRecoveryQuestions && body.action === "reject") {
        const title = "Preguntas de recuperación: rechazado";
        const bodyText = `Tu solicitud fue rechazada. Motivo: ${rejectReason}`;
        const notifData = { field: "recovery_questions", url: "/settings", message: bodyText, title, reason: rejectReason };
        const created = await appliaStorage.createNotification({
          userId,
          type: "account_change_request_rejected",
          data: notifData,
        });
        const io = getIO();
        if (io) {
          io.to(`user:${userId}`).emit("notification", {
            id: (created as any)?.id,
            type: "account_change_request_rejected",
            title,
            body: bodyText,
            data: notifData,
          });
        }
        void notificationService
          .sendPushToUser(userId, { title, body: bodyText, data: { url: "/settings" } })
          .catch((err) => console.error("[push-account-change] recovery_questions reject:", err));
      }

      // Notificar y habilitar edición (grants) si se aprueba
      if (userId && allowed && body.action === "approve") {
        const u = (await appliaStorage.getUserById(userId, true)) as any;
        const current = u ?? {};
        const grants = (current.profileEditGrants ?? {}) as any;
        const next = { ...grants, [field]: true };
        await appliaStorage.updateUser(userId, { profileEditGrants: next } as any);

        const title = `${capLabel(field)}: aprobado`;
        const bodyText = "Abre Configuración para actualizar tu perfil.";
        const notifData = { field, url: "/settings", message: bodyText, title };
        const created = await appliaStorage.createNotification({
          userId,
          type: "account_change_request_approved",
          data: notifData,
        });

        const io = getIO();
        if (io) {
          io.to(`user:${userId}`).emit("notification", {
            id: (created as any)?.id,
            type: "account_change_request_approved",
            title,
            body: bodyText,
            data: notifData,
          });
        }
        void notificationService
          .sendPushToUser(userId, {
            title,
            body: bodyText,
            data: { url: "/settings" },
          })
          .catch((err) => console.error("[push-account-change] approve:", err));
      }

      if (userId && allowed && body.action === "reject") {
        const title = `${capLabel(field)}: rechazado`;
        const bodyText = `Tu solicitud fue rechazada. Motivo: ${rejectReason}`;
        const notifData = { field, url: "/settings", message: bodyText, title, reason: rejectReason };
        const created = await appliaStorage.createNotification({
          userId,
          type: "account_change_request_rejected",
          data: notifData,
        });

        const io = getIO();
        if (io) {
          io.to(`user:${userId}`).emit("notification", {
            id: (created as any)?.id,
            type: "account_change_request_rejected",
            title,
            body: bodyText,
            data: notifData,
          });
        }
        void notificationService
          .sendPushToUser(userId, {
            title,
            body: bodyText,
            data: { url: "/settings" },
          })
          .catch((err) => console.error("[push-account-change] reject:", err));
      }

      if (userId && allowedVehicle && body.action === "approve" && parsedVehicleProposal) {
        const provider = await catalogService.getProviderByUserId(userId);
        if (provider) {
          const categories = await catalogService.getCategories();
          const cat = categories.find((c) => c.id === parsedVehicleProposal!.categoryId);
          const slug = String((cat as { slug?: string })?.slug ?? "");
          const mobilityPatch = buildMobilityCategoryApprovalPatch(
            provider as Parameters<typeof buildMobilityCategoryApprovalPatch>[0],
            parsedVehicleProposal.categoryId,
            slug,
            categories,
          );
          await catalogService.updateProvider((provider as { id: number }).id, {
            ...mobilityPatch,
            subcategoryId: parsedVehicleProposal.subcategoryId ?? null,
            goBrands: parsedVehicleProposal.goBrands,
          } as any);
          await catalogService.syncProviderCategorySlotsFromServices((provider as { id: number }).id);
          await appliaStorage.upsertPrimaryProviderVehicle({
            providerId: (provider as { id: number }).id,
            userId,
            vehicle: parsedVehicleProposal.vehicle,
          });
        }
        const title = "Tu vehículo ya está configurado";
        const bodyText =
          "El equipo aprobó tu solicitud. Abre Configuración para ver placa, tipo de unidad y datos actualizados.";
        const notifData = {
          field: "vehicle",
          url: SETTINGS_URL_AFTER_VEHICLE_CHANGE_RESOLVED,
          message: bodyText,
          title,
        };
        const created = await appliaStorage.createNotification({
          userId,
          type: "vehicle_change_request_approved",
          data: notifData,
        });
        const io = getIO();
        if (io) {
          io.to(`user:${userId}`).emit("notification", {
            id: (created as any)?.id,
            type: "vehicle_change_request_approved",
            title,
            body: bodyText,
            data: notifData,
          });
        }
        void notificationService
          .sendPushToUser(userId, {
            title,
            body: bodyText,
            data: {
              url: SETTINGS_URL_AFTER_VEHICLE_CHANGE_RESOLVED,
              type: "vehicle_change_request_approved",
            },
          })
          .catch((err) => console.error("[push-vehicle-change] approve:", err));
      }

      if (userId && allowedVehicle && body.action === "reject") {
        const title = "Vehículo: solicitud rechazada";
        const bodyText = `Tu solicitud de cambio de vehículo fue rechazada. Motivo: ${rejectReason}`;
        const notifData = { field: "vehicle", url: "/settings", message: bodyText, title, reason: rejectReason };
        const created = await appliaStorage.createNotification({
          userId,
          type: "vehicle_change_request_rejected",
          data: notifData,
        });
        const io = getIO();
        if (io) {
          io.to(`user:${userId}`).emit("notification", {
            id: (created as any)?.id,
            type: "vehicle_change_request_rejected",
            title,
            body: bodyText,
            data: notifData,
          });
        }
        void notificationService
          .sendPushToUser(userId, {
            title,
            body: bodyText,
            data: { url: "/settings" },
          })
          .catch((err) => console.error("[push-vehicle-change] reject:", err));
      }

      return res.json({ request: resolved });
    } catch (e: any) {
      if (e instanceof z.ZodError) return res.status(400).json({ message: "Datos inválidos", errors: e.errors });
      const msg = e instanceof Error ? e.message : "Error";
      const code = String(msg).toLowerCase().includes("ya fue resuelta") ? 409 : 400;
      console.error("Error resolving account change request:", e);
      return res.status(code).json({ message: msg });
    }
  });

  const verifyingStatusActionSchema = z.object({
    action: z.enum(["approve", "reject"]),
    reason: z.string().trim().min(3).max(600).optional(),
  });

  app.patch(
    "/api/admin/verifying-status/:userId/identification",
    authenticateJWT,
    requireFullAdmin,
    async (req: any, res) => {
      try {
        const userId = String(req.params.userId ?? "").trim();
        if (!userId) return res.status(400).json({ message: "userId es requerido" });

        const parsed = verifyingStatusActionSchema.parse(req.body);
        const status = parsed.action === "approve" ? "verified" : "rejected";
        const rejectReason = status === "rejected" ? String(parsed.reason ?? "").trim() : "";
        if (status === "rejected" && rejectReason.length < 3) {
          return res.status(400).json({ message: "Debes indicar el motivo del rechazo." });
        }

        const updated = await appliaStorage.setVerifyingStatusIdentification(userId, status as any);
        if (status === "verified") {
          await maybeVerifyProfessional(userId);
        }

        // --- Auditoría ---
        try {
          const isApprove = status === "verified";
          await createAdminAuditEvent({
            action: isApprove ? "associate_onboarding_approved" : "associate_onboarding_rejected",
            adminUserId: String(req.user?.id ?? ""),
            affectedUserId: userId,
            meta: isApprove
              ? { documentKind: "identification" }
              : { documentKind: "identification", reason: rejectReason },
          });
        } catch {
          /* ignore */
        }

        // --- Notificar al usuario ---
        try {
          const isApprove = status === "verified";
          const title = isApprove ? "Identificación aprobada" : "Identificación rechazada";
          const msg = isApprove
            ? "Tu identificación ha sido aprobada correctamente."
            : `Tu identificación ha sido rechazada. Motivo: ${rejectReason}`;

          await appliaStorage.createNotification({
            userId,
            type: "verification_result",
            data: { step: "identification", status, message: msg, url: "/professional-dashboard" }
          });

          const io = getIO();
          if (io) {
            io.to(`user:${userId}`).emit("notification", {
              type: "verification_result",
              title,
              body: msg,
              data: { step: "identification", status, url: "/professional-dashboard" }
            });
          }

          void notificationService.sendPushToUser(userId, {
            title,
            body: msg,
            data: { step: "identification", status, url: "/professional-dashboard" }
          }).catch(err => console.error("[push-id-res] Error:", err));
        } catch (err) {
          console.error("Error notificando resultado id:", err);
        }
        // ----------------------------

        return res.status(200).json(updated);
      } catch (error: any) {
        const msg = error?.message || "Error";
        const code = String(msg).toLowerCase().includes("pending") || String(msg).toLowerCase().includes("no está") ? 409 : 400;
        return res.status(code).json({ message: msg });
      }
    }
  );

  app.patch(
    "/api/admin/verifying-status/:userId/transaction",
    authenticateJWT,
    requireFullAdmin,
    async (req: any, res) => {
      try {
        const userId = String(req.params.userId ?? "").trim();
        if (!userId) return res.status(400).json({ message: "userId es requerido" });

        const parsed = verifyingStatusActionSchema.parse(req.body);
        const status = parsed.action === "approve" ? "verified" : "rejected";
        const rejectReason = status === "rejected" ? String(parsed.reason ?? "").trim() : "";
        if (status === "rejected" && rejectReason.length < 3) {
          return res.status(400).json({ message: "Debes indicar el motivo del rechazo." });
        }

        const updated = await appliaStorage.setVerifyingStatusTransaction(userId, status as any);
        let verificationReportId: number | null = null;
        if (status === "verified") {
          await maybeVerifyProfessional(userId);
          try {
            const providerAfter = await appliaStorage.getProviderByUserId(userId);
            if (providerAfter) {
              const approvalBase = (() => {
                const raw = (updated as any)?.transacction_date;
                const s = raw != null ? String(raw).trim() : "";
                // `yyyy-MM-dd` → usar mediodía UTC para evitar bordes por TZ/DST.
                if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T12:00:00Z`);
                return new Date();
              })();
                const profVer = await appliaStorage.getProfessionalVerificationByUserId(userId);
              const receipt = (profVer?.transferReceiptCode ?? "").trim();
              const months =
                typeof (profVer as any)?.subscriptionMonths === "number" && Number.isFinite((profVer as any).subscriptionMonths)
                  ? Math.max(1, Math.min(12, Math.trunc((profVer as any).subscriptionMonths)))
                  : 1;
                const monthlyUsd =
                  typeof (profVer as any)?.subscriptionMonthlyUsd === "number" && Number.isFinite((profVer as any).subscriptionMonthlyUsd)
                    ? Math.max(0, Number((profVer as any).subscriptionMonthlyUsd))
                    : 15;
              const txDate = String((updated as any)?.transacction_date ?? "").trim();
              const paymentKey = receipt && txDate ? `${receipt}|${txDate}|${months}` : "";

              const alreadyApplied =
                paymentKey &&
                String((providerAfter as any)?.visibilitySubscriptionLastPaymentKey ?? "").trim() === paymentKey;

              if (!alreadyApplied) {
              const nextIso = extendVisibilitySubscriptionEndsAtByMonths(
                (providerAfter as { visibilitySubscriptionEndsAt?: unknown }).visibilitySubscriptionEndsAt,
                months,
                approvalBase,
              );
                await appliaStorage.updateProvider(Number((providerAfter as { id: number }).id), {
                  visibilitySubscriptionEndsAt: nextIso,
                  visibilitySubscriptionLastPaymentKey: paymentKey || null,
                  visibilitySubscriptionLastPaymentApprovedAt: new Date(),
                  visibilitySubscriptionLastPaymentApprovedBy: String(req.user?.id ?? ""),
                } as any);
              }
            }
          } catch (err) {
            console.error("[admin] visibilitySubscriptionEndsAt extend:", err);
          }
          
          // Reporte financiero (factura USD 15): completar pendiente o crear si faltaba al subir comprobante
          try {
            const reports = await appliaStorage.getFinancialReports(userId);
            const pendingFee = reports.find((r: { type?: string; status?: string }) => r.type === "verification_fee" && r.status === "pending");
            if (pendingFee) {
              const rid = pendingFee.id != null ? Number(pendingFee.id) : NaN;
              verificationReportId = Number.isFinite(rid) ? rid : null;
              await appliaStorage.updateFinancialReportStatus(pendingFee.id, "completed");
            } else {
              const alreadyDone = reports.find(
                (r: { type?: string; status?: string }) => r.type === "verification_fee" && r.status === "completed",
              );
              if (alreadyDone) {
                const rid = alreadyDone.id != null ? Number(alreadyDone.id) : NaN;
                verificationReportId = Number.isFinite(rid) ? rid : null;
              } else {
                const profVer = await appliaStorage.getProfessionalVerificationByUserId(userId);
                const months =
                  typeof (profVer as any)?.subscriptionMonths === "number" && Number.isFinite((profVer as any).subscriptionMonths)
                    ? Math.max(1, Math.min(12, Math.trunc((profVer as any).subscriptionMonths)))
                    : 1;
                const monthlyUsd =
                  typeof (profVer as any)?.subscriptionMonthlyUsd === "number" && Number.isFinite((profVer as any).subscriptionMonthlyUsd)
                    ? Math.max(0, Number((profVer as any).subscriptionMonthlyUsd))
                    : 15;
                const created = await appliaStorage.createFinancialReport({
                  userId,
                  type: "verification_fee",
                  amount: (monthlyUsd * months).toFixed(2),
                  currency: "USD",
                  status: "completed",
                  description: `Pago por suscripción de visibilidad (${months} mes(es))`,
                  createdAt: new Date(),
                });
                const cr = created?.id != null ? Number(created.id) : NaN;
                verificationReportId = Number.isFinite(cr) ? cr : null;
              }
            }
          } catch (err) {
            console.error("Error actualizando reporte financiero:", err);
          }
        } else {
          // Rechazo: marcar cobro pendiente como rechazado para poder crear uno nuevo al reenviar comprobante
          try {
            const reports = await appliaStorage.getFinancialReports(userId);
            const pendingFee = reports.find(r => r.type === "verification_fee" && r.status === "pending");
            if (pendingFee) {
              await appliaStorage.updateFinancialReportStatus(pendingFee.id, "rejected");
            }
          } catch (err) {
            console.error("Error actualizando reporte financiero (rechazo):", err);
          }
        }

        // --- Notificar al usuario ---
        try {
          const isApprove = status === "verified";
          const title = isApprove ? "Pago verificado" : "Pago rechazado";
          const msg = isApprove
            ? "Tu comprobante de pago ha sido verificado correctamente."
            : `Tu comprobante de pago ha sido rechazado. Motivo: ${rejectReason}`;

          const txNotifyData = (() => {
            const base: Record<string, unknown> = {
              step: "transaction",
              status,
              message: msg,
            };
            if (isApprove) {
              base.url =
                verificationReportId != null
                  ? `/professional-dashboard?tab=invoices&verificationInvoice=1&reportId=${verificationReportId}`
                  : `/professional-dashboard?tab=invoices&verificationInvoice=1`;
              if (verificationReportId != null) base.reportId = verificationReportId;
            } else {
              base.url = "/professional-dashboard";
            }
            return base;
          })();

          const pushNotifyData: Record<string, string> = {
            step: "transaction",
            status,
            message: msg,
            url:
              isApprove && verificationReportId != null
                ? `/professional-dashboard?tab=invoices&verificationInvoice=1&reportId=${verificationReportId}`
                : isApprove
                  ? `/professional-dashboard?tab=invoices&verificationInvoice=1`
                  : "/professional-dashboard",
          };
          if (isApprove && verificationReportId != null) {
            pushNotifyData.reportId = String(verificationReportId);
          }

          await appliaStorage.createNotification({
            userId,
            type: "verification_result",
            data: txNotifyData as any,
          });

          const io = getIO();
          if (io) {
            io.to(`user:${userId}`).emit("notification", {
              type: "verification_result",
              title,
              body: msg,
              data: txNotifyData,
            });
          }

          void notificationService.sendPushToUser(userId, {
            title,
            body: msg,
            data: pushNotifyData,
          }).catch(err => console.error("[push-tx-res] Error:", err));
        } catch (err) {
          console.error("Error notificando resultado tx:", err);
        }
        // ----------------------------

        // --- Auditoría ---
        try {
          const isApprove = status === "verified";
          const providerForAudit = await appliaStorage.getProviderByUserId(userId);
          const isRenewal = (providerForAudit as any)?.isVerified === true;
          const profVerForAudit = await appliaStorage.getProfessionalVerificationByUserId(userId);
          const categoriesForAudit = await appliaStorage.getCategories();
          const vehicleForAudit = userId ? await appliaStorage.getPrimaryVehicleFullByUserId(userId) : null;
          await createAdminAuditEvent({
            action: isApprove
              ? "subscription_payment_approved"
              : "subscription_payment_rejected",
            adminUserId: String(req.user?.id ?? ""),
            affectedUserId: userId,
            meta: buildSubscriptionPaymentAuditMeta({
              requestType: isRenewal ? "renewal" : "onboarding",
              provider: providerForAudit as any,
              professionalVerification: profVerForAudit as any,
              categories: categoriesForAudit,
              hasVehicle: vehicleForAudit != null,
              ...(isApprove ? {} : { rejectReason }),
            }),
          });
        } catch {
          /* ignore */
        }

        return res.status(200).json(updated);
      } catch (error: any) {
        const msg = error?.message || "Error";
        const code = String(msg).toLowerCase().includes("pending") || String(msg).toLowerCase().includes("no está") ? 409 : 400;
        return res.status(code).json({ message: msg });
      }
    }
  );

  /**
   * GET /api/admin/providers/with-services
   * Lista profesionales que tienen al menos un servicio (activo o no), con métricas para el admin panel.
   * Incluye rating (de user), estado de verificación (provider.isVerified) y conteo de reservas.
   */
  app.get("/api/admin/providers/with-services", authenticateJWT, requireStaffFromDb, async (_req, res) => {
    try {
      // Usamos getAllServices y agrupamos por providerId para filtrar solo proveedores con servicios.
      const services = await adminListAllServices();
      const byProviderId = new Map<number, any[]>();
      for (const s of services ?? []) {
        const pid = (s as { providerId?: number; provider?: { id?: number } }).providerId ?? (s as any)?.provider?.id;
        if (pid == null) continue;
        const arr = byProviderId.get(Number(pid)) ?? [];
        arr.push(s);
        byProviderId.set(Number(pid), arr);
      }

      const items: Array<{
        providerId: number;
        userId: string;
        name: string;
        email?: string | null;
        profession?: string | null;
        category?: string | null;
        serviceCount: number;
        bookingsCount: number;
        rating: number;
        ratingCount: number;
        verified: boolean;
      }> = [];

      for (const [providerId, providerServices] of Array.from(byProviderId.entries())) {
        const provider = await appliaStorage.getProvider(providerId);
        if (!provider) continue;
        const userId = String((provider as { userId?: string }).userId ?? "");
        if (!userId) continue;
        const rawUser = await appliaStorage.getUserById(userId);
        const u = rawUser as { name?: string; firstName?: string; lastName?: string; email?: string | null; rating?: number; ratingCount?: number } | null;
        const name =
          (u?.name ?? [u?.firstName ?? "", u?.lastName ?? ""].filter(Boolean).join(" ").trim()) || "Usuario";
        const rating = typeof u?.rating === "number" ? u.rating : 5;
        const ratingCount = typeof u?.ratingCount === "number" ? u.ratingCount : 0;
        const email = u?.email ?? null;

        const bookings = await appliaStorage.getBookingsByProvider(providerId);
        const bookingsCount = (bookings ?? []).length;

        items.push({
          providerId,
          userId,
          name,
          email,
          profession: (provider as { profession?: string | null }).profession ?? null,
          category: (provider as { category?: string | null }).category ?? null,
          serviceCount: providerServices.length,
          bookingsCount,
          rating,
          ratingCount,
          verified: (provider as { isVerified?: boolean | null }).isVerified === true,
        });
      }

      // Orden: más reservas primero
      items.sort((a, b) => b.bookingsCount - a.bookingsCount);
      return res.status(200).json({ providers: items, total: items.length });
    } catch (error) {
      console.error("Error listing providers with services:", error);
      return res.status(500).json({ message: "Error al listar asociados" });
    }
  });

  /**
   * GET /api/admin/services/active
   * Staff (admin o Soporte TI): asociados con servicios activos, agrupados por proveedor (una fila por persona).
   * Filtro de marca: Servicios técnicos, Servicios profesionales o Go unificado (Car · Delivery · Shop), incluye vehículo y goBrands.
   */
  app.get("/api/admin/services/active", authenticateJWT, requireStaffFromDb, async (req: any, res) => {
    try {
      const role = req.user?.role as string | undefined;
      const hiddenForRole = new Set(await getHiddenCategorySlugsForRole(role));
      const search = String(req.query.search ?? "").trim();
      const brandFilterId = String(req.query.brandSlug ?? "").trim();

      const db = getFirestore();
      if (!db) {
        const list = (await adminListAllServices()) ?? [];
        const categories = (await appliaStorage.getCategories()) ?? [];
        const active = list.filter((s: any) => s?.isActive !== false);
        const providerCache = new Map<number, any>();
        const userCache = new Map<string, any>();
        const vehicleCache = new Map<number, boolean>();
        const flat: AdminActiveProviderFlatInput[] = [];

        for (const s of active) {
          const providerId = Number(s?.providerId);
          if (!Number.isFinite(providerId) || providerId <= 0) continue;
          const provider =
            providerCache.get(providerId) ?? (await appliaStorage.getProvider(providerId));
          if (!provider) continue;
          providerCache.set(providerId, provider);

          const category = (categories as any[]).find((c) => Number(c.id) === Number(s?.categoryId)) ?? null;
          const slug = String(category?.slug ?? "");
          if (slug && hiddenForRole.has(slug)) continue;

          const userId = String((provider as any)?.userId ?? "");
          const user = userId ? (userCache.get(userId) ?? (await appliaStorage.getUserById(userId))) : null;
          if (userId) userCache.set(userId, user);

          let hasVehicle = vehicleCache.get(providerId);
          if (hasVehicle === undefined) {
            const v = await appliaStorage.getPrimaryVehicleByProviderId(providerId);
            hasVehicle = !!v;
            vehicleCache.set(providerId, hasVehicle);
          }

          flat.push({
            providerId,
            userId,
            userName:
              (user as any)?.name ??
              [String((user as any)?.firstName ?? ""), String((user as any)?.lastName ?? "")]
                .filter(Boolean)
                .join(" ")
                .trim(),
            userEmail: (user as any)?.email ?? null,
            providerVerified: (provider as any)?.isVerified === true,
            providerProfession: (provider as any)?.profession ?? null,
            provider: provider as any,
            hasVehicle,
            service: {
              id: Number(s?.id),
              title: String(s?.title ?? ""),
              categoryId: Number(s?.categoryId),
              categorySlug: category?.slug ?? null,
              categoryDisplayName: category ? getCategoryDisplayName(category) : null,
            },
          });
        }

        const providers = buildAdminActiveProviderDirectory(flat, {
          search,
          brandFilterId,
          categories,
        });
        return res.status(200).json({ providers, total: providers.length });
      }

      const [categoriesSnap, servicesSnap] = await Promise.all([
        db.collection(FIRESTORE_COLLECTIONS.CATEGORIES).get(),
        db.collection(FIRESTORE_COLLECTIONS.SERVICES).get(),
      ]);
      const categories = categoriesSnap.docs.map((d) => ({ id: parseInt(d.id, 10), ...d.data() })) as any[];
      const catById = new Map<number, any>();
      for (const c of categories) catById.set(Number(c.id), c);

      const serviceDocs = servicesSnap.docs.map((d) => ({ id: parseInt(d.id, 10), ...d.data() })) as any[];
      const activeServices = serviceDocs.filter((s) => s?.isActive !== false);

      const providerCache = new Map<number, any>();
      const userCache = new Map<string, any>();
      const vehicleCache = new Map<number, boolean>();
      const flat: AdminActiveProviderFlatInput[] = [];

      for (const s of activeServices) {
        const providerId = Number(s?.providerId);
        if (!Number.isFinite(providerId) || providerId <= 0) continue;

        const provider =
          providerCache.get(providerId) ?? (await appliaStorage.getProvider(providerId));
        if (!provider) continue;
        providerCache.set(providerId, provider);

        const userId = String((provider as any)?.userId ?? "");
        const user = userId ? (userCache.get(userId) ?? (await appliaStorage.getUserById(userId))) : null;
        if (userId) userCache.set(userId, user);

        const category = catById.get(Number(s?.categoryId)) ?? null;
        const slug = String(category?.slug ?? "");
        if (slug && hiddenForRole.has(slug)) continue;

        let hasVehicle = vehicleCache.get(providerId);
        if (hasVehicle === undefined) {
          const v = await appliaStorage.getPrimaryVehicleByProviderId(providerId);
          hasVehicle = !!v;
          vehicleCache.set(providerId, hasVehicle);
        }

        flat.push({
          providerId,
          userId,
          userName:
            (user as any)?.name ??
            [String((user as any)?.firstName ?? ""), String((user as any)?.lastName ?? "")]
              .filter(Boolean)
              .join(" ")
              .trim(),
          userEmail: (user as any)?.email ?? null,
          providerVerified: (provider as any)?.isVerified === true,
          providerProfession: (provider as any)?.profession ?? null,
          provider: provider as any,
          hasVehicle,
          service: {
            id: Number(s?.id),
            title: String(s?.title ?? ""),
            categoryId: Number(s?.categoryId),
            categorySlug: category?.slug ?? null,
            categoryDisplayName: category ? getCategoryDisplayName(category) : null,
          },
        });
      }

      const providers = buildAdminActiveProviderDirectory(flat, {
        search,
        brandFilterId,
        categories,
      });
      return res.status(200).json({ providers, total: providers.length });
    } catch (e) {
      console.error("Error listing active services (admin):", e);
      return res.status(500).json({ message: "Error al listar servicios activos" });
    }
  });

  /**
   * GET /api/admin/service-brands
   * Admin-only: lista marcas (Servicios técnicos / Servicios técnicos / Servicios profesionales / etc.) con conteos de servicios activos/inactivos.
   * Nota: "marca" aquí = categoría (categories) cuyo slug está en DEFAULT_CATEGORIES.
   */
  app.get("/api/admin/service-brands", authenticateJWT, requireFullAdmin, async (_req, res) => {
    try {
      const [categories, services] = await Promise.all([appliaStorage.getCategories(), adminListAllServices()]);
      const brandSlugs = new Set(
        DEFAULT_CATEGORIES.map((c) => c.slug).filter((s) => !isRetiredProviderCategorySlug(s)),
      );
      const hiddenSlugs = new Set(await getHiddenCategorySlugs());
      const brands = (categories ?? [])
        .filter((c: any) => {
          const slug = String(c?.slug ?? "");
          return brandSlugs.has(slug) && !isRetiredProviderCategorySlug(slug);
        })
        .map((c: any) => {
          const catId = Number(c.id);
          const svc = (services ?? [])
            .filter((s: any) => serviceBelongsToBrand(s, catId, categories ?? []))
            .filter((s: any) => s?.provider?.isVerified === true);
          const activeServices = svc.filter((s: any) => s?.isActive !== false).length;
          const inactiveServices = svc.length - activeServices;
          const slug = String(c.slug ?? "");
          const uiHidden = hiddenSlugs.has(slug);
          return {
            categoryId: catId,
            slug,
            name: String(c.name ?? ""),
            displayName: getCategoryDisplayName(c),
            uiHidden,
            totalServices: svc.length,
            activeServices,
            inactiveServices,
          };
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName, "es"));
      return res.status(200).json({ brands });
    } catch (e) {
      console.error("Error listing service brands:", e);
      return res.status(500).json({ message: "Error al listar marcas de servicios" });
    }
  });

  /**
   * POST /api/admin/catalog/seed-categories
   * Crea en Firestore solo las categorías base que falten (no recrea slugs retirados como `maintenance`).
   */
  app.post("/api/admin/catalog/seed-categories", authenticateJWT, requireFullAdmin, async (_req, res) => {
    try {
      const result = await catalogService.seedCategories();
      return res.status(200).json({
        ok: true,
        created: result.created,
        message:
          result.created.length > 0
            ? `Se crearon ${result.created.length} categoría(s): ${result.created.join(", ")}`
            : "No faltaba ninguna categoría base por crear.",
      });
    } catch (e) {
      console.error("Error seeding categories:", e);
      return res.status(500).json({ message: "Error al sincronizar categorías base" });
    }
  });

  /**
   * GET /api/admin/category-visibility/by-role
   * Admin-only: mapa de slugs ocultos por rol (además del ocultamiento global).
   */
  app.get("/api/admin/category-visibility/by-role", authenticateJWT, requireFullAdmin, async (_req, res) => {
    try {
      const map = await getHiddenCategorySlugsByRole();
      return res.status(200).json({ byRole: map });
    } catch (e) {
      console.error("Error reading role category visibility:", e);
      return res.status(500).json({ message: "Error al leer visibilidad por rol" });
    }
  });

  const roleVisibilityPatchSchema = z.object({
    role: z.string().min(1).max(50),
    hiddenSlugs: z.array(z.string().min(1).max(50)).default([]),
  });

  /**
   * PATCH /api/admin/category-visibility/by-role
   * Admin-only: define slugs ocultos para un rol (no afecta admin).
   */
  app.patch("/api/admin/category-visibility/by-role", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const parsed = roleVisibilityPatchSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Datos inválidos" });
      if (parsed.data.role === "admin") return res.status(400).json({ message: "No se puede configurar ocultamiento para admin" });
      const byRole = await setHiddenCategorySlugsForRole(parsed.data.role, parsed.data.hiddenSlugs);
      return res.status(200).json({ ok: true, byRole });
    } catch (e: any) {
      const msg = e?.message || "Error al guardar visibilidad por rol";
      return res.status(400).json({ message: msg });
    }
  });

  const brandToggleSchema = z.object({ isActive: z.boolean() });

  /**
   * PATCH /api/admin/service-brands/:categoryId
   * Admin-only: activa/desactiva TODOS los servicios de una marca (categoryId).
   */
  app.patch("/api/admin/service-brands/:categoryId", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const categoryId = Number(req.params.categoryId);
      if (!Number.isFinite(categoryId) || categoryId <= 0) {
        return res.status(400).json({ message: "categoryId inválido" });
      }
      const parsed = brandToggleSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Datos inválidos" });

      // Preparar info de marca para notificaciones
      const categories = await appliaStorage.getCategories();
      const cat = (categories ?? []).find((c: any) => Number(c?.id) === categoryId);
      const slug = String((cat as any)?.slug ?? "");
      const brandDisplay = cat ? getCategoryDisplayName(cat) : `Categoría ${categoryId}`;

      // 1) Visibilidad de la marca en UI (chips)
      try {
        if (slug) {
          const currentHidden = new Set(await getHiddenCategorySlugs());
          if (parsed.data.isActive) currentHidden.delete(slug);
          else currentHidden.add(slug);
          await setHiddenCategorySlugs(Array.from(currentHidden));
        }
      } catch (e) {
        console.error("Error updating category visibility:", e);
      }

      const all = await adminListAllServices();
      const target = (all ?? []).filter((s: any) => serviceBelongsToBrand(s, categoryId, categories ?? []));
      const ids = target.map((s: any) => Number(s?.id)).filter((id: any) => Number.isFinite(id));

      await Promise.all(ids.map((id) => appliaStorage.updateService(Number(id), { isActive: parsed.data.isActive })));

      // 2) Notificar a admins (solo rol admin) que se cambió el estatus de una marca/servicios
      try {
        const adminUserId = String((req as any).user?.id ?? "");
        const adminWhoProcessed = adminUserId ? await appliaStorage.getUserById(adminUserId) : null;
        const adminName =
          (adminWhoProcessed as { name?: string; firstName?: string; lastName?: string; email?: string } | null)?.name ??
          ([((adminWhoProcessed as any)?.firstName ?? ""), ((adminWhoProcessed as any)?.lastName ?? "")].filter(Boolean).join(" ") ||
            (adminWhoProcessed as any)?.email ||
            "Un administrador");
        const actionLabel = parsed.data.isActive ? "activó" : "desactivó";
        const title = "Cambio de estatus de marca";
        const body = `${adminName} ${actionLabel} ${brandDisplay}.`;

        const allAdmins = await getFullAdminUsers(appliaStorage);
        for (const admin of allAdmins ?? []) {
          const aid = (admin as { id?: string }).id;
          if (!aid) continue;
          // Notificar a todos los admins (incluyendo al que ejecutó) según tu requerimiento
          await appliaStorage.createNotification({
            userId: aid,
            type: "admin",
            data: {
              type: "brand_status_changed",
              brandCategoryId: categoryId,
              brandSlug: slug || undefined,
              brandName: brandDisplay,
              isActive: parsed.data.isActive,
              changedByAdminId: adminUserId || undefined,
              changedByAdminName: adminName,
              message: body,
            },
          });
          void notificationService
            .sendPushToUser(aid, {
              title,
              body,
              data: {
                url: "/admin?tab=services",
                type: "admin",
                adminEvent: "brand_status_changed",
                brandCategoryId: String(categoryId),
                brandSlug: slug,
                isActive: String(parsed.data.isActive),
              },
            })
            .catch(() => {});
        }

        const io = getIO();
        if (io) {
          sendNotificationToAdmins(io, {
            type: "brand_status_changed",
            data: { categoryId, slug, brandName: brandDisplay, isActive: parsed.data.isActive, changedByAdminName: adminName },
          });
        }
      } catch (e) {
        console.error("Error notifying admins on brand toggle:", e);
      }

      return res.status(200).json({ ok: true, updated: ids.length });
    } catch (e) {
      console.error("Error toggling brand services:", e);
      return res.status(500).json({ message: "Error al actualizar servicios de la marca" });
    }
  });

  /**
   * GET /api/admin/service-brands/:categoryId/providers
   * Admin-only: lista "usuarios" (proveedores) dentro de una marca con filtros básicos.
   */
  app.get("/api/admin/service-brands/:categoryId/providers", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const categoryId = Number(req.params.categoryId);
      if (!Number.isFinite(categoryId) || categoryId <= 0) {
        return res.status(400).json({ message: "categoryId inválido" });
      }
      const search = String(req.query.search ?? "").trim().toLowerCase();
      const minRating = req.query.minRating != null ? Number(req.query.minRating) : undefined;
      const sort = String(req.query.sort ?? "rating_desc");
      const subcategoryId =
        req.query.subcategoryId != null && String(req.query.subcategoryId).trim() !== ""
          ? Number(req.query.subcategoryId)
          : undefined;

      const [services, categories] = await Promise.all([adminListAllServices(), appliaStorage.getCategories()]);
      let inBrand = (services ?? []).filter((s: any) => serviceBelongsToBrand(s, categoryId, categories ?? []));
      if (subcategoryId != null && Number.isFinite(subcategoryId) && subcategoryId > 0) {
        inBrand = inBrand.filter((s: any) => Number(s?.subcategoryId) === subcategoryId);
      }

      const byProvider = new Map<number, any[]>();
      for (const s of inBrand) {
        const pid = Number(s?.providerId);
        if (!Number.isFinite(pid)) continue;
        const arr = byProvider.get(pid) ?? [];
        arr.push(s);
        byProvider.set(pid, arr);
      }

      const items: Array<{
        providerId: number;
        userId: string;
        name: string;
        email?: string | null;
        rating: number;
        ratingCount: number;
        verified: boolean;
        totalServices: number;
        activeServices: number;
        inactiveServices: number;
      }> = [];

      for (const [providerId, svc] of Array.from(byProvider.entries())) {
        const provider = await appliaStorage.getProvider(providerId);
        if (!provider) continue;
        const userId = String((provider as any)?.userId ?? "");
        if (!userId) continue;
        const rawUser = await appliaStorage.getUserById(userId);
        const u = rawUser as any;
        const name = (u?.name ?? [u?.firstName ?? "", u?.lastName ?? ""].filter(Boolean).join(" ").trim()) || "Usuario";
        const email = u?.email ?? null;
        const rating = typeof u?.rating === "number" ? u.rating : Number(u?.rating ?? 5) || 5;
        const ratingCount = typeof u?.ratingCount === "number" ? u.ratingCount : Number(u?.ratingCount ?? 0) || 0;

        const totalServices = svc.length;
        const activeServices = svc.filter((s: any) => s?.isActive !== false).length;
        const inactiveServices = totalServices - activeServices;

        // Documento Firestore (sin depender de `svc[0].provider` del listado, que a veces no coincide).
        const platformVerified = (provider as { isVerified?: unknown }).isVerified === true;
        const adminAsAssociate = isFullAdmin(u?.role);
        if (!platformVerified && !adminAsAssociate) continue;

        const verified = platformVerified || adminAsAssociate;

        const haystack = `${name} ${email ?? ""}`.toLowerCase();
        if (search && !haystack.includes(search)) continue;
        if (minRating != null && Number.isFinite(minRating) && rating < minRating) continue;

        items.push({
          providerId,
          userId,
          name,
          email,
          rating,
          ratingCount,
          verified,
          totalServices,
          activeServices,
          inactiveServices,
        });
      }

      const cmpName = (a: any, b: any) => a.name.localeCompare(b.name, "es");
      const cmpRatingDesc = (a: any, b: any) => (b.rating ?? 0) - (a.rating ?? 0) || cmpName(a, b);
      const cmpRatingAsc = (a: any, b: any) => (a.rating ?? 0) - (b.rating ?? 0) || cmpName(a, b);
      const cmpActiveDesc = (a: any, b: any) => (b.activeServices ?? 0) - (a.activeServices ?? 0) || cmpRatingDesc(a, b);

      if (sort === "name_asc") items.sort(cmpName);
      else if (sort === "rating_asc") items.sort(cmpRatingAsc);
      else if (sort === "active_desc") items.sort(cmpActiveDesc);
      else items.sort(cmpRatingDesc);

      return res.status(200).json({ providers: items, total: items.length });
    } catch (e) {
      console.error("Error listing brand providers:", e);
      return res.status(500).json({ message: "Error al listar asociados de la marca" });
    }
  });

  const providerToggleSchema = z.object({ isActive: z.boolean() });

  /**
   * PATCH /api/admin/providers/:providerId/services
   * Admin-only: activa/desactiva servicios del proveedor (en todas sus marcas).
   */
  app.patch("/api/admin/providers/:providerId/services", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const providerId = Number(req.params.providerId);
      if (!Number.isFinite(providerId) || providerId <= 0) {
        return res.status(400).json({ message: "providerId inválido" });
      }
      const parsed = providerToggleSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Datos inválidos" });

      const provider = await appliaStorage.getProvider(providerId);
      const providerUserId = String((provider as any)?.userId ?? "");

      const all = await adminListAllServices();
      const target = (all ?? []).filter((s: any) => Number(s?.providerId) === providerId);
      const ids = target.map((s: any) => Number(s?.id)).filter((id: any) => Number.isFinite(id));
      await Promise.all(ids.map((id) => appliaStorage.updateService(Number(id), { isActive: parsed.data.isActive })));

      return res.status(200).json({ ok: true, updated: ids.length });
    } catch (e) {
      console.error("Error toggling provider services:", e);
      return res.status(500).json({ message: "Error al actualizar servicios del asociado" });
    }
  });

  const adminProviderDetailUserPatchSchema = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    email: z.string().email().optional(),
    phone: z.string().trim().max(50).optional().nullable(),
    role: z.string().trim().min(1).max(50).optional(),
    newPassword: z.string().min(6).max(100).optional(),
  });

  const adminProviderDetailProviderPatchSchema = z.object({
    profession: z.string().trim().min(1).max(200).optional(),
    bio: z.string().trim().max(8000).optional(),
    yearsExperience: z.number().int().min(0).max(80).optional(),
    hourlyRate: z.string().trim().max(32).optional().nullable(),
    skills: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
    isVerified: z.boolean().optional(),
    categoryId: z.number().int().positive().nullable().optional(),
    secondCategoryId: z.number().int().positive().nullable().optional(),
    thirdCategoryId: z.number().int().positive().nullable().optional(),
    subcategoryId: z.number().int().positive().nullable().optional(),
    goBrands: z.array(z.enum(["transport", "delivery"])).nullable().optional(),
    preparationLevel: z.string().trim().max(8000).optional().nullable(),
    certifications: z.string().trim().max(8000).optional().nullable(),
    subscriptionCategorySlug: z.string().trim().max(80).optional().nullable(),
    visibilitySubscriptionEndsAt: z.string().trim().max(64).optional().nullable(),
    extendSubscriptionMonths: z.number().int().min(1).max(12).optional(),
    goDriverOfferTitle: z.string().trim().max(500).optional().nullable(),
    goDriverOfferDescription: z.string().trim().max(5000).optional().nullable(),
  });

  const adminProviderDetailServicePatchSchema = z.object({
    id: z.number().int().positive(),
    title: z.string().trim().min(1).max(500).optional(),
    description: z.string().trim().max(5000).optional(),
    price: z.string().trim().max(32).optional(),
    imageUrl: z.string().trim().max(2000).optional(),
    isActive: z.boolean().optional(),
    categoryId: z.number().int().positive().optional(),
    subcategoryId: z.number().int().positive().nullable().optional(),
    listingBio: z.string().trim().max(8000).optional().nullable(),
    listingProfession: z.string().trim().max(200).optional().nullable(),
    listingYearsExperience: z.number().int().min(0).max(80).optional().nullable(),
    listingSkills: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
    listingPreparationLevel: z.string().trim().max(8000).optional().nullable(),
    listingCertifications: z.string().trim().max(8000).optional().nullable(),
  });

  const adminProviderDetailPatchSchema = z.object({
    user: adminProviderDetailUserPatchSchema.optional(),
    provider: adminProviderDetailProviderPatchSchema.optional(),
    services: z.array(adminProviderDetailServicePatchSchema).optional(),
    vehicle: z.record(z.string(), z.unknown()).optional().nullable(),
  });

  function categoryLabelById(categories: Array<{ id: number; slug?: string; name?: string }>, id: unknown): string | null {
    const n = Number(id);
    if (!Number.isFinite(n) || n <= 0) return null;
    const c = categories.find((x) => Number(x.id) === n);
    if (!c) return `Categoría #${n}`;
    return getCategoryDisplayName(c as { slug?: string; name?: string });
  }

  /**
   * GET /api/admin/providers/:providerId/detail
   * Ficha completa del asociado (usuario, categorías, servicios, vehículo, suscripción).
   */
  app.get("/api/admin/providers/:providerId/detail", authenticateJWT, requireStaffFromDb, async (req, res) => {
    try {
      const providerId = Number(req.params.providerId);
      if (!Number.isFinite(providerId) || providerId <= 0) {
        return res.status(400).json({ message: "providerId inválido" });
      }
      const provider = await appliaStorage.getProvider(providerId);
      if (!provider) return res.status(404).json({ message: "Asociado no encontrado" });

      const userId = String((provider as { userId?: string }).userId ?? "");
      const rawUser = userId ? await appliaStorage.getUserById(userId) : null;
      const u = rawUser as Record<string, unknown> | null;
      const user = u
        ? {
            id: userId,
            name: String(u.name ?? u.firstName ?? ""),
            lastName: String(u.lastName ?? ""),
            email: (u.email as string | null) ?? null,
            phone: (u.phone as string | null) ?? null,
            role: String(u.role ?? "client"),
            rating: typeof u.rating === "number" ? u.rating : Number(u.rating) || 5,
            ratingCount: typeof u.ratingCount === "number" ? u.ratingCount : 0,
            wallet: typeof u.wallet === "number" ? u.wallet : null,
          }
        : null;

      const categories = await appliaStorage.getCategories();
      const allServices = (await adminListAllServices()) ?? [];
      const providerServices = allServices.filter((s: any) => Number(s?.providerId) === providerId);

      const catSlugById = (categoryId: unknown): string | null => {
        const n = Number(categoryId);
        const c = categories.find((x) => Number(x.id) === n);
        return (c as { slug?: string })?.slug ?? null;
      };

      const subNameCache = new Map<number, string>();
      const subName = async (subId: unknown) => {
        const n = Number(subId);
        if (!Number.isFinite(n) || n <= 0) return null;
        if (subNameCache.has(n)) return subNameCache.get(n) ?? null;
        const sub = await appliaStorage.getSubcategoryById(n);
        const name = sub?.name ?? null;
        if (name) subNameCache.set(n, name);
        return name;
      };

      const services = await Promise.all(
        providerServices.map(async (s: any) => {
          const subcategoryId = (s as { subcategoryId?: number | null }).subcategoryId ?? null;
          return {
            id: Number(s.id),
            title: String(s.title ?? ""),
            description: String(s.description ?? ""),
            price: String(s.price ?? "0"),
            imageUrl: String(s.imageUrl ?? ""),
            isActive: s.isActive !== false,
            categoryId: Number(s.categoryId),
            categorySlug: catSlugById(s.categoryId),
            categoryDisplayName: categoryLabelById(categories, s.categoryId),
            subcategoryId,
            subcategoryName: await subName(subcategoryId),
            listingBio: (s as { listingBio?: string | null }).listingBio ?? null,
            listingProfession: (s as { listingProfession?: string | null }).listingProfession ?? null,
            listingYearsExperience: (s as { listingYearsExperience?: number | null }).listingYearsExperience ?? null,
            listingSkills: (s as { listingSkills?: string[] | null }).listingSkills ?? [],
            listingPreparationLevel: (s as { listingPreparationLevel?: string | null }).listingPreparationLevel ?? null,
            listingCertifications: (s as { listingCertifications?: string | null }).listingCertifications ?? null,
          };
        }),
      );

      const p = provider as Record<string, unknown>;
      const visibilityEndsRaw = p.visibilitySubscriptionEndsAt;
      const visibilityEndsIso =
        parseVisibilitySubscriptionEndMs(visibilityEndsRaw) != null
          ? new Date(parseVisibilitySubscriptionEndMs(visibilityEndsRaw)!).toISOString()
          : null;

      const categorySlots = [
        { slot: "primary" as const, categoryId: p.categoryId ?? null, subcategoryId: p.subcategoryId ?? null },
        { slot: "second" as const, categoryId: p.secondCategoryId ?? null, subcategoryId: null },
        { slot: "third" as const, categoryId: p.thirdCategoryId ?? null, subcategoryId: null },
      ].map((row) => ({
        ...row,
        categoryDisplayName: categoryLabelById(categories, row.categoryId),
        subcategoryName: row.subcategoryId != null ? null : null,
      }));

      for (const row of categorySlots) {
        if (row.slot === "primary" && row.subcategoryId != null) {
          (row as { subcategoryName: string | null }).subcategoryName = await subName(row.subcategoryId);
        }
      }

      const vehicle = userId ? await appliaStorage.getPrimaryVehicleFullByUserId(userId) : null;
      const bookings = await appliaStorage.getBookingsByProvider(providerId);
      const profVer = userId ? await appliaStorage.getProfessionalVerificationByUserId(userId) : null;
      const primaryCatId = Number((provider as { categoryId?: unknown }).categoryId);
      const primaryCatRow =
        Number.isFinite(primaryCatId) && primaryCatId > 0
          ? categories.find((c) => Number(c.id) === primaryCatId)
          : undefined;
      const providerCategorySlug =
        (primaryCatRow as { slug?: string } | undefined)?.slug ??
        (String((provider as { category?: string }).category ?? "").trim() || null);

      return res.status(200).json({
        provider: {
          id: providerId,
          userId,
          profession: String(p.profession ?? ""),
          bio: String(p.bio ?? ""),
          yearsExperience: Number(p.yearsExperience ?? 0),
          hourlyRate: p.hourlyRate != null ? String(p.hourlyRate) : null,
          skills: Array.isArray(p.skills) ? (p.skills as string[]) : [],
          isVerified: p.isVerified === true,
          categoryId: p.categoryId ?? null,
          category: p.category ?? null,
          secondCategoryId: p.secondCategoryId ?? null,
          thirdCategoryId: p.thirdCategoryId ?? null,
          subcategoryId: p.subcategoryId ?? null,
          subcategory: (provider as { subcategory?: { id: number; name: string } | null }).subcategory ?? null,
          goBrands: Array.isArray(p.goBrands) ? p.goBrands : [],
          preparationLevel: String(p.preparationLevel ?? p.coursesCompleted ?? ""),
          certifications: String(p.certifications ?? ""),
          subscriptionCategorySlug: (p.subscriptionCategorySlug as string | null) ?? null,
          visibilitySubscriptionEndsAt: visibilityEndsIso,
          subscriptionDaysRemaining: visibilityEndsIso ? listingSubscriptionDaysRemaining(visibilityEndsIso) : null,
          goDriverOfferTitle: (p.goDriverOfferTitle as string | null) ?? null,
          goDriverOfferDescription: (p.goDriverOfferDescription as string | null) ?? null,
        },
        user,
        categorySlots,
        services,
        vehicle,
        bookingsCount: (bookings ?? []).length,
        verificationDocuments: {
          avatar:
            rawUser && typeof (rawUser as { avatar?: unknown }).avatar === "string"
              ? ((rawUser as { avatar: string }).avatar)
              : null,
          userIdentification:
            rawUser && typeof (rawUser as { user_identification?: unknown }).user_identification === "string"
              ? ((rawUser as { user_identification: string }).user_identification)
              : null,
          professionalCredentialUrl: profVer?.professionalCredentialUrl ?? null,
          providerCategorySlug,
        },
        categories: categories.map((c) => ({
          id: c.id,
          slug: (c as { slug?: string }).slug ?? "",
          displayName: getCategoryDisplayName(c as { slug?: string; name?: string }),
        })),
      });
    } catch (e) {
      console.error("Error fetching provider detail:", e);
      return res.status(500).json({ message: "Error al cargar el asociado" });
    }
  });

  /**
   * PATCH /api/admin/providers/:providerId/detail
   * Admin: actualiza usuario, proveedor, servicios y vehículo en una sola operación.
   */
  app.patch("/api/admin/providers/:providerId/detail", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const providerId = Number(req.params.providerId);
      if (!Number.isFinite(providerId) || providerId <= 0) {
        return res.status(400).json({ message: "providerId inválido" });
      }
      const provider = await appliaStorage.getProvider(providerId);
      if (!provider) return res.status(404).json({ message: "Asociado no encontrado" });

      const parsed = adminProviderDetailPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Datos inválidos", errors: parsed.error.flatten() });
      }
      const body = parsed.data;
      const userId = String((provider as { userId?: string }).userId ?? "");

      if (body.user && userId) {
        const userPatch: Record<string, unknown> = {};
        if (body.user.name !== undefined) userPatch.name = body.user.name;
        if (body.user.lastName !== undefined) userPatch.lastName = body.user.lastName;
        if (body.user.email !== undefined) userPatch.email = body.user.email;
        if (body.user.phone !== undefined) userPatch.phone = body.user.phone;
        const existingUser = await appliaStorage.getUserById(userId);
        const previousRole = String((existingUser as { role?: string })?.role ?? "");
        let roleChanged = false;
        if (body.user.role !== undefined) {
          userPatch.role = body.user.role;
          roleChanged = body.user.role !== previousRole;
          if (body.user.role === "professional" && previousRole !== "professional") {
            userPatch.acceptedProviderTermsOfUse = false;
          }
        }
        if (Object.keys(userPatch).length > 0) await userService.updateUser(userId, userPatch);
        if (roleChanged && body.user.role !== undefined) {
          await applyRoleChangeSideEffects(userId, previousRole, body.user.role);
        }
        if (body.user.newPassword) {
          const hashed = await bcrypt.hash(body.user.newPassword, 10);
          await appliaStorage.updateUserPassword(userId, hashed);
        }
      }

      if (body.provider) {
        const provPatch: Record<string, unknown> = {};
        const p = body.provider;
        if (p.profession !== undefined) provPatch.profession = p.profession;
        if (p.bio !== undefined) provPatch.bio = p.bio;
        if (p.yearsExperience !== undefined) provPatch.yearsExperience = p.yearsExperience;
        if (p.hourlyRate !== undefined) provPatch.hourlyRate = p.hourlyRate;
        if (p.skills !== undefined) provPatch.skills = p.skills;
        if (p.isVerified !== undefined) provPatch.isVerified = p.isVerified;
        if (p.categoryId !== undefined) provPatch.categoryId = p.categoryId;
        if (p.secondCategoryId !== undefined) provPatch.secondCategoryId = p.secondCategoryId;
        if (p.thirdCategoryId !== undefined) provPatch.thirdCategoryId = p.thirdCategoryId;
        if (p.subcategoryId !== undefined) provPatch.subcategoryId = p.subcategoryId;
        if (p.goBrands !== undefined) provPatch.goBrands = p.goBrands;
        if (p.preparationLevel !== undefined) {
          provPatch.preparationLevel = p.preparationLevel;
          provPatch.coursesCompleted = p.preparationLevel;
        }
        if (p.certifications !== undefined) provPatch.certifications = p.certifications;
        if (p.subscriptionCategorySlug !== undefined) provPatch.subscriptionCategorySlug = p.subscriptionCategorySlug;
        if (p.goDriverOfferTitle !== undefined) provPatch.goDriverOfferTitle = p.goDriverOfferTitle;
        if (p.goDriverOfferDescription !== undefined) provPatch.goDriverOfferDescription = p.goDriverOfferDescription;

        if (p.extendSubscriptionMonths != null) {
          const prev = (provider as { visibilitySubscriptionEndsAt?: unknown }).visibilitySubscriptionEndsAt;
          provPatch.visibilitySubscriptionEndsAt = extendVisibilitySubscriptionEndsAtByMonths(
            prev,
            p.extendSubscriptionMonths,
          );
        } else if (p.visibilitySubscriptionEndsAt !== undefined) {
          const raw = p.visibilitySubscriptionEndsAt;
          if (raw == null || String(raw).trim() === "") {
            provPatch.visibilitySubscriptionEndsAt = null;
          } else {
            const ms = parseVisibilitySubscriptionEndMs(raw);
            if (ms == null) return res.status(400).json({ message: "Fecha de fin de suscripción inválida" });
            provPatch.visibilitySubscriptionEndsAt = new Date(ms).toISOString();
          }
        }

        if (Object.keys(provPatch).length > 0) {
          await catalogService.updateProvider(providerId, provPatch as any);
        }
      }

      if (body.services?.length) {
        const all = (await adminListAllServices()) ?? [];
        const ownedIds = new Set(
          all.filter((s: any) => Number(s?.providerId) === providerId).map((s: any) => Number(s.id)),
        );
        for (const svc of body.services) {
          if (!ownedIds.has(svc.id)) continue;
          const { id, ...rest } = svc;
          const patch: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(rest)) {
            if (v !== undefined) patch[k] = v;
          }
          if (Object.keys(patch).length > 0) {
            patch.lastEditedAt = new Date();
            await catalogService.updateService(id, patch as any);
          }
        }
        await catalogService.syncProviderCategorySlotsFromServices(providerId);
      }

      if (body.vehicle !== undefined && userId) {
        if (body.vehicle === null) {
          /* no borrar vehículo desde admin por ahora */
        } else if (Object.keys(body.vehicle).length > 0) {
          const existingVehicle = (await appliaStorage.getPrimaryVehicleFullByUserId(userId)) ?? {};
          const fullVehicle = insertProviderVehicleSchema.safeParse({
            license_plate: "",
            model_year: new Date().getFullYear(),
            brand: "",
            model: "",
            vehicle_status: "active",
            vehicle_type: "car",
            is_pet_friendly: false,
            ...existingVehicle,
            ...body.vehicle,
          });
          if (!fullVehicle.success) {
            return res.status(400).json({ message: "Datos de vehículo inválidos", issues: fullVehicle.error.flatten() });
          }
          await appliaStorage.upsertPrimaryProviderVehicle({
            providerId,
            userId,
            vehicle: fullVehicle.data,
          });
        }
      }

      return res.status(200).json({ ok: true, providerId });
    } catch (e) {
      console.error("Error updating provider detail:", e);
      return res.status(500).json({ message: "Error al guardar el asociado" });
    }
  });

  /**
   * GET /api/admin/taxi/rides
   * Servicios Transporte en curso / completados / cancelados (estado en memoria del proceso).
   */
  app.get("/api/admin/taxi/rides", authenticateJWT, requireStaffFromDb, async (req, res) => {
    try {
      const bucketRaw = String(req.query.bucket ?? "active").trim().toLowerCase();
      const bucket =
        bucketRaw === "completed" || bucketRaw === "cancelled" ? bucketRaw : "active";
      const page = Math.max(1, parseInt(String(req.query.page), 10) || 1);
      const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit), 10) || 10));

      let list: Awaited<ReturnType<typeof listTaxiActiveRidesForAdmin>>;
      if (bucket === "active") {
        list = await listTaxiActiveRidesForAdmin();
      } else {
        const history = await listMobilityRideHistoryForAdmin(bucket);
        list = history.map((h) => ({
          id: h.id,
          bucket: mobilityHistoryAdminBucket(h.outcome),
          status: h.outcome,
          statusLabel: h.statusLabel,
          riderUserId: "",
          riderName: h.riderName,
          driverUserId: null,
          driverName: h.driverName,
          vehicleType: "auto" as const,
          vehicleLabel: h.vehicleLabel,
          startLabel: h.startLabel,
          endLabel: h.endLabel,
          createdAt: h.endedAt,
        }));
      }

      const total = list.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(totalPages, page);
      const start = (safePage - 1) * limit;
      const rides = list.slice(start, start + limit);

      const historyCounts = await countMobilityRideHistoryByOutcome();
      const activeCount = (await listTaxiActiveRidesForAdmin()).length;

      return res.status(200).json({
        rides,
        bucket,
        page: safePage,
        limit,
        total,
        totalPages,
        counts: {
          active: activeCount,
          completed: historyCounts.completed,
          cancelled: historyCounts.cancelled,
        },
      });
    } catch (error) {
      console.error("Error listing admin taxi rides:", error);
      return res.status(500).json({ message: "Error al listar servicios Transporte" });
    }
  });

  /**
   * GET /api/admin/bookings
   * Lista todas las reservas (admin), enriquecidas con service + provider + client (cuando el storage lo provee).
   * Estrategia: iterar todos los proveedores y unir sus bookings (cada booking pertenece a 1 providerId).
   */
  app.get("/api/admin/bookings", authenticateJWT, requireStaffFromDb, async (_req, res) => {
    try {
      const providers = await appliaStorage.getAllProviders();
      const map = new Map<number, any>();
      for (const p of providers ?? []) {
        const providerId = (p as { id?: number }).id;
        if (providerId == null) continue;
        const bookings = await appliaStorage.getBookingsByProvider(Number(providerId));
        for (const b of bookings ?? []) {
          const bid = Number((b as { id?: number }).id);
          if (!Number.isFinite(bid)) continue;
          map.set(bid, b);
        }
      }
      const list = Array.from(map.values());
      const toMs = (x: unknown) =>
        x instanceof Date
          ? x.getTime()
          : (x as { toDate?: () => Date })?.toDate?.()?.getTime?.() ?? (typeof x === "string" ? new Date(x).getTime() : 0);
      list.sort((a: any, b: any) => toMs(b.createdAt ?? b.date) - toMs(a.createdAt ?? a.date));
      return res.status(200).json({ bookings: list, total: list.length });
    } catch (error) {
      console.error("Error listing admin bookings:", error);
      return res.status(500).json({ message: "Error al listar reservas" });
    }
  });

  const adminUpdateBookingSchema = z.object({
    status: z.enum(["pending", "confirmed", "in_progress", "completed", "cancelled"]).optional(),
    cost: z.number().min(0).optional(),
    scheduleIso: z.string().min(1).optional(),
  });

  /**
   * PATCH /api/admin/bookings/:id
   * Permite al admin corregir status/costo/horario. Se recomienda usarlo solo en casos especiales.
   */
  app.patch("/api/admin/bookings/:id", authenticateJWT, requireStaffFromDb, async (req: any, res) => {
    try {
      const bookingId = Number(req.params.id);
      if (!Number.isFinite(bookingId)) return res.status(400).json({ message: "ID inválido" });
      const body = adminUpdateBookingSchema.parse(req.body);
      const current = await appliaStorage.getBooking(bookingId);
      if (!current) return res.status(404).json({ message: "Reserva no encontrada" });

      if (body.cost != null) {
        await appliaStorage.updateBookingCost(bookingId, body.cost);
      }
      if (body.scheduleIso) {
        const d = new Date(body.scheduleIso);
        if (!Number.isFinite(d.getTime())) return res.status(400).json({ message: "scheduleIso inválido" });
        await appliaStorage.updateBookingSchedule(bookingId, d);
      }

      if (body.status) {
        const bid = current as { confirmedByClient?: boolean; status?: string };
        if (body.status === "completed") {
          if (bid.confirmedByClient === true) {
            await appliaStorage.completeBookingAndReleaseEscrow(bookingId);
          } else {
            await appliaStorage.updateBookingStatus(bookingId, "completed");
          }
        } else if (body.status === "cancelled") {
          if (bid.confirmedByClient === true) {
            await appliaStorage.cancelBookingAndRefundClientEscrow(bookingId);
          } else {
            await appliaStorage.updateBookingStatus(bookingId, "cancelled");
          }
        } else {
          await appliaStorage.updateBookingStatus(bookingId, body.status);
        }
      }

      const updated = await appliaStorage.getBooking(bookingId);
      await applyServiceBookingChatLifecycle(getIO(), appliaStorage, updated ?? current);
      return res.status(200).json(updated ?? current);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Datos inválidos", errors: error.errors });
      }
      console.error("Error updating admin booking:", error);
      return res.status(500).json({ message: "Error al actualizar la reserva" });
    }
  });

  /**
   * GET /api/admin/conversations
   * Lista conversaciones para auditoría (sin filtro de gracia de 24h ni ocultamiento por usuario).
   */
  app.get("/api/admin/conversations", authenticateJWT, requireStaffFromDb, async (req: any, res) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
      const conversations = await appliaStorage.listConversationsForAdmin({ limit });
      return res.status(200).json({ conversations, total: conversations.length });
    } catch (error) {
      console.error("Error listing admin conversations:", error);
      return res.status(500).json({ message: "Error al listar conversaciones" });
    }
  });

  /**
   * GET /api/admin/conversations/:id/messages
   * Historial de mensajes para revisión interna (staff).
   */
  app.get("/api/admin/conversations/:id/messages", authenticateJWT, requireStaffFromDb, async (req: any, res) => {
    try {
      const conversationId = Number(req.params.id);
      if (!Number.isFinite(conversationId)) return res.status(400).json({ message: "ID inválido" });
      const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
      const before = req.query.before != null ? Number(req.query.before) : undefined;
      const { messages, hasMore } = await appliaStorage.getMessagesByConversation(conversationId, {
        limit,
        before: before && !Number.isNaN(before) ? before : undefined,
      });
      return res.status(200).json({ messages, hasMore });
    } catch (error) {
      console.error("Error fetching admin conversation messages:", error);
      return res.status(500).json({ message: "Error al cargar mensajes" });
    }
  });

  // GET /api/admin/withdrawals - Lista usuarios con withdrawingFunds > 0 (solo admin)
  app.get("/api/admin/withdrawals", authenticateJWT, requireFullAdmin, async (_req, res) => {
    try {
      const list = await appliaStorage.getUsersWithPendingWithdrawals();
      return res.status(200).json(list);
    } catch (error) {
      console.error("Error listing pending withdrawals:", error);
      return res.status(500).json({ message: "Error al listar solicitudes de retiro" });
    }
  });

  const withdrawalActionSchema = z.object({
    action: z.enum(["approve", "reject"]),
    adminNote: z.string().max(500).optional().transform((v) => (v && v.trim() ? v.trim() : undefined)),
  });

  // PATCH /api/admin/withdrawals/:userId - Aprobar o rechazar retiro (solo admin). Atómico + notificación al usuario. adminNote opcional.
  app.patch("/api/admin/withdrawals/:userId", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const userId = (req.params.userId as string)?.trim();
      if (!userId) return res.status(400).json({ message: "userId es requerido" });
      const parsed = withdrawalActionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "action debe ser 'approve' o 'reject'" });
      }
      const adminUserId = req.user?.id as string;
      const { action, adminNote } = parsed.data;

      if (action === "approve") {
        // Liquidación: withdrawingFunds → 0 y registro en historial; el monto NO se transfiere a cuenta admin (pago externo manual).
        const { transfer, user } = await appliaStorage.processWithdrawalApproval(userId, adminUserId);
        const professionalName = (user as { name?: string; firstName?: string; lastName?: string; email?: string }).name
          ?? ([((user as { firstName?: string }).firstName ?? ""), ((user as { lastName?: string }).lastName ?? "")].filter(Boolean).join(" ") || (user as { email?: string }).email || "Usuario");
        const amountFormatted = new Intl.NumberFormat("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(transfer.amount);

        const approvedMessage = "Tu retiro fue aprobado. Tus fondos fueron enviados a la cuenta bancaria registrada.";
        const notificationData: Record<string, unknown> = {
          message: approvedMessage,
          amount: transfer.amount,
          transferId: transfer.id,
        };
        if (adminNote) notificationData.adminNote = adminNote;

        if (!SUPPRESS_APPLIA_WALLET_FLOW_NOTIFICATIONS) {
          await appliaStorage.createNotification({
            userId,
            type: "withdrawal_approved",
            data: notificationData,
          });
          const io = getIO();
          const bodyWithNote = adminNote ? `${approvedMessage} Nota: ${adminNote}` : approvedMessage;
          if (io) {
            io.to(`user:${userId}`).emit("notification", {
              type: "withdrawal_approved",
              title: "Retiro aprobado",
              body: bodyWithNote,
              data: { message: approvedMessage, amount: transfer.amount, transferId: transfer.id, adminNote: adminNote ?? undefined },
            });
          }
          void notificationService.sendPushToUser(userId, {
            title: "Retiro aprobado",
            body: bodyWithNote,
          }).catch(() => {});

          // Notificar a los demás admins: el retiro ya fue procesado por otro admin (queda en historial para evitar duplicados)
          const adminWhoProcessed = await appliaStorage.getUserById(adminUserId);
          const adminName = (adminWhoProcessed as { name?: string; firstName?: string; lastName?: string; email?: string })?.name
            ?? ([((adminWhoProcessed as { firstName?: string })?.firstName ?? ""), ((adminWhoProcessed as { lastName?: string })?.lastName ?? "")].filter(Boolean).join(" ") || (adminWhoProcessed as { email?: string })?.email || "Un administrador");
          const allAdmins = await getFullAdminUsers(appliaStorage);
          for (const admin of allAdmins ?? []) {
            const aid = (admin as { id?: string }).id;
            if (aid && aid !== adminUserId) {
              await appliaStorage.createNotification({
                userId: aid,
                type: "admin",
                data: {
                  type: "withdrawal_processed_by_other",
                  action: "approved",
                  message: `El retiro de ${professionalName} ($${amountFormatted} USD) fue aprobado por ${adminName}. Ya no aparece en Solicitudes de Retiro.`,
                  professionalUserId: userId,
                  professionalName,
                  amount: transfer.amount,
                  amountFormatted,
                  processedByAdminId: adminUserId,
                  processedByAdminName: adminName,
                },
              });
              void notificationService
                .sendPushToUser(aid, {
                  title: "Retiro aprobado por otro admin",
                  body: `El retiro de ${professionalName} ($${amountFormatted} USD) fue aprobado por ${adminName}.`,
                  data: {
                    url: "/admin?tab=payouts",
                    type: "admin",
                    withdrawalType: "withdrawal_processed_by_other",
                    action: "approved",
                    professionalUserId: userId,
                    professionalName,
                    amountFormatted,
                  },
                })
                .catch((err) => console.error("[push] Error notificando retiro aprobado por otro admin:", err));
            }
          }
          const ioBroadcast = getIO();
          if (ioBroadcast) {
            sendNotificationToAdmins(ioBroadcast, {
              type: "withdrawal_processed_by_other",
              action: "approved",
              data: { professionalUserId: userId, professionalName, amountFormatted, processedByAdminName: adminName },
            });
          }
        }

        return res.status(200).json({ message: "Pago aprobado y registrado.", transfer, user: toPlainUser(user) });
      } else {
        // Rollback: withdrawingFunds regresa íntegramente al wallet del profesional; luego withdrawingFunds = 0.
        const { user, amount: rejectedAmount } = await appliaStorage.processWithdrawalRejection(userId);
        await appliaStorage.recordWithdrawalRejection(
          userId,
          rejectedAmount,
          adminUserId,
          (user as { bankName?: string }).bankName,
          (user as { accountNumber?: string }).accountNumber
        );
        const professionalName = (user as { name?: string; firstName?: string; lastName?: string; email?: string }).name
          ?? ([((user as { firstName?: string }).firstName ?? ""), ((user as { lastName?: string }).lastName ?? "")].filter(Boolean).join(" ") || (user as { email?: string }).email || "Usuario");

        const rejectedMessage = "Tu solicitud de retiro fue rechazada. Los fondos fueron devueltos a tu Saldo Applia.";
        const rejectionData: Record<string, unknown> = { message: rejectedMessage };
        if (adminNote) rejectionData.adminNote = adminNote;

        if (!SUPPRESS_APPLIA_WALLET_FLOW_NOTIFICATIONS) {
          await appliaStorage.createNotification({
            userId,
            type: "withdrawal_rejected",
            data: rejectionData,
          });
          const io = getIO();
          const bodyReject = adminNote ? `${rejectedMessage} Nota: ${adminNote}` : rejectedMessage;
          if (io) {
            io.to(`user:${userId}`).emit("notification", {
              type: "withdrawal_rejected",
              title: "Retiro rechazado",
              body: bodyReject,
              data: { message: rejectedMessage, adminNote: adminNote ?? undefined },
            });
          }
          void notificationService.sendPushToUser(userId, {
            title: "Retiro rechazado",
            body: bodyReject,
          }).catch(() => {});

          const adminWhoProcessed = await appliaStorage.getUserById(adminUserId);
          const adminName = (adminWhoProcessed as { name?: string; firstName?: string; lastName?: string; email?: string })?.name
            ?? ([((adminWhoProcessed as { firstName?: string })?.firstName ?? ""), ((adminWhoProcessed as { lastName?: string })?.lastName ?? "")].filter(Boolean).join(" ") || (adminWhoProcessed as { email?: string })?.email || "Un administrador");
          const allAdmins = await getFullAdminUsers(appliaStorage);
          for (const admin of allAdmins ?? []) {
            const aid = (admin as { id?: string }).id;
            if (aid && aid !== adminUserId) {
              await appliaStorage.createNotification({
                userId: aid,
                type: "admin",
                data: {
                  type: "withdrawal_processed_by_other",
                  action: "rejected",
                  message: `El retiro de ${professionalName} fue rechazado por ${adminName}. Los fondos fueron devueltos a su Saldo Applia.`,
                  professionalUserId: userId,
                  professionalName,
                  processedByAdminId: adminUserId,
                  processedByAdminName: adminName,
                },
              });
              void notificationService
                .sendPushToUser(aid, {
                  title: "Retiro rechazado por otro admin",
                  body: `El retiro de ${professionalName} fue rechazado por ${adminName}.`,
                  data: {
                    url: "/admin?tab=payouts",
                    type: "admin",
                    withdrawalType: "withdrawal_processed_by_other",
                    action: "rejected",
                    professionalUserId: userId,
                    professionalName,
                  },
                })
                .catch((err) => console.error("[push] Error notificando retiro rechazado por otro admin:", err));
            }
          }
          const ioBroadcast = getIO();
          if (ioBroadcast) {
            sendNotificationToAdmins(ioBroadcast, {
              type: "withdrawal_processed_by_other",
              action: "rejected",
              data: { professionalUserId: userId, professionalName, processedByAdminName: adminName },
            });
          }
        }

        return res.status(200).json({ message: "Retiro rechazado; fondos devueltos al Saldo Applia del usuario.", user: toPlainUser(user) });
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg === "Usuario no encontrado" || msg === "No hay retiro pendiente") {
        return res.status(404).json({ message: msg });
      }
      console.error("Error processing withdrawal:", error);
      return res.status(500).json({ message: "Error al procesar la solicitud de retiro" });
    }
  });

  // GET /api/admin/withdrawals/history - Historial de retiros (aprobados/rechazados) con paginación y filtro
  app.get("/api/admin/withdrawals/history", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const page = Math.max(1, parseInt(String(req.query.page), 10) || 1);
      const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit), 10) || 10));
      const status = (req.query.status as string)?.toLowerCase();
      const validStatus =
        status === "approved" || status === "rejected" || status === "pending" ? status : "all";
      const { items, total } = await appliaStorage.getWithdrawalHistory({ page, limit, status: validStatus });
      return res.status(200).json({ items, total, page, limit });
    } catch (error) {
      console.error("Error listing withdrawal history:", error);
      return res.status(500).json({ message: "Error al listar historial de retiros" });
    }
  });

  /** Estadísticas agregadas para el panel admin (filtro día / semana / mes / año). */
  app.get("/api/admin/dashboard-stats", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const parsed = z
        .enum(["day", "week", "month", "year"])
        .safeParse(typeof req.query.period === "string" ? req.query.period : "week");
      const preset = (parsed.success ? parsed.data : "week") as AdminDashboardStatsPreset;
      const { from, to } = getDashboardStatsRange(preset);
      const stats = await appliaStorage.getAdminDashboardStats({ from, to });
      return res.status(200).json({
        preset,
        range: { from: from.toISOString(), to: to.toISOString() },
        ...stats,
      });
    } catch (error) {
      console.error("Error building admin dashboard stats:", error);
      return res.status(500).json({ message: "Error al cargar estadísticas" });
    }
  });

  // ==================== CATEGORÍAS Y SUBCATEGORÍAS ====================
  const categoryImageUrlSchema = z
    .union([z.string().trim().max(2000), z.literal(""), z.null()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (v === null || v === "") return null;
      const t = String(v).trim();
      return t || null;
    })
    .refine(
      (v) => v === undefined || v === null || categoryIconUrlLooksLikePng(v),
      { message: "Debe ser una imagen PNG (.png)." },
    );

  const updateCategorySchema = z.object({
    name: z.string().min(1).max(200).optional(),
    slug: z.string().max(200).optional(),
    icon: z.string().max(100).optional(),
    imageUrl: categoryImageUrlSchema,
  });

  /** Lista completa de categorías (incluye legacy tipo legal/financial en `categories`) para gestión en admin. */
  app.get("/api/admin/categories", authenticateJWT, requireFullAdmin, async (_req, res) => {
    try {
      const categories = await catalogService.getCategories();
      return res.status(200).json(categories ?? []);
    } catch (error) {
      console.error("Error listing admin categories:", error);
      return res.status(500).json({ message: "Error al listar categorías" });
    }
  });

  app.patch("/api/admin/categories/:id", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id) || id <= 0) return res.status(400).json({ message: "ID inválido" });
      const parsed = updateCategorySchema.parse(req.body);
      
      const updated = await catalogService.updateCategory(id, parsed as any);
      if (!updated) return res.status(404).json({ message: "Categoría no encontrada" });
      return res.status(200).json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ message: "Datos inválidos", errors: error.errors });
      console.error("Error updating category:", error);
      return res.status(500).json({ message: "Error al actualizar categoría" });
    }
  });

  const createSubcategorySchema = z.object({
    name: z.string().min(1).max(200),
    slug: z.string().min(1).max(200),
    categoryId: z.number().int().positive(),
    categorySlug: z.string().optional(),
    icon: z.string().optional(),
    imageUrl: categoryImageUrlSchema,
  });

  app.post("/api/admin/subcategories", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const parsed = createSubcategorySchema.parse(req.body);
      const created = await catalogService.createSubcategory(parsed);
      return res.status(201).json(created);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ message: "Datos inválidos", errors: error.errors });
      console.error("Error creating subcategory:", error);
      return res.status(500).json({ message: "Error al crear subcategoría" });
    }
  });

  const updateSubcategorySchema = z.object({
    name: z.string().min(1).max(200).optional(),
    slug: z.string().max(200).optional(),
    categoryId: z.number().int().positive().optional(),
    categorySlug: z.string().optional(),
    icon: z.string().optional(),
    imageUrl: categoryImageUrlSchema,
  });

  app.patch("/api/admin/subcategories/:id", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id) || id <= 0) return res.status(400).json({ message: "ID inválido" });
      const parsed = updateSubcategorySchema.parse(req.body);
      
      const updated = await catalogService.updateSubcategory(id, parsed);
      if (!updated) return res.status(404).json({ message: "Subcategoría no encontrada" });
      return res.status(200).json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ message: "Datos inválidos", errors: error.errors });
      console.error("Error updating subcategory:", error);
      return res.status(500).json({ message: "Error al actualizar subcategoría" });
    }
  });

  // GET /api/admin/promotional-codes — Listar códigos promocionales
  app.get("/api/admin/promotional-codes", authenticateJWT, requireFullAdmin, async (_req: any, res) => {
    try {
      const codes = await promotionalCodeService.listPromotionalCodes();
      return res.json(codes);
    } catch (error) {
      console.error("Error listing promotional codes:", error);
      return res.status(500).json({ message: "Error al listar códigos promocionales" });
    }
  });

  // POST /api/admin/promotional-codes — Crear código promocional / ticket
  app.post("/api/admin/promotional-codes", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const parsed = createPromotionalCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Datos inválidos", errors: parsed.error.flatten() });
      }

      const created = await promotionalCodeService.createPromotionalCode(parsed.data);
      return res.status(201).json(created);
    } catch (error) {
      if (error instanceof PromotionalCodeConflictError) {
        return res.status(409).json({ message: error.message });
      }
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Datos inválidos", errors: error.flatten() });
      }
      console.error("Error creating promotional code:", error);
      return res.status(500).json({ message: "Error al crear código promocional" });
    }
  });

  // PATCH /api/admin/promotional-codes/:id — Actualizar código promocional
  app.patch("/api/admin/promotional-codes/:id", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id) || id <= 0) {
        return res.status(400).json({ message: "ID inválido" });
      }

      const parsed = updatePromotionalCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Datos inválidos", errors: parsed.error.flatten() });
      }

      const updated = await promotionalCodeService.updatePromotionalCode(id, parsed.data);
      return res.json(updated);
    } catch (error) {
      if (error instanceof PromotionalCodeNotFoundError) {
        return res.status(404).json({ message: error.message });
      }
      if (error instanceof PromotionalCodeConflictError) {
        return res.status(409).json({ message: error.message });
      }
      if (error instanceof PromotionalCodeLockedError) {
        return res.status(409).json({ message: error.message });
      }
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Datos inválidos", errors: error.flatten() });
      }
      console.error("Error updating promotional code:", error);
      return res.status(500).json({ message: "Error al actualizar código promocional" });
    }
  });

  // DELETE /api/admin/promotional-codes/:id — Eliminar código promocional
  app.delete("/api/admin/promotional-codes/:id", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const id = Number(req.params.id);
      if (Number.isNaN(id) || id <= 0) {
        return res.status(400).json({ message: "ID inválido" });
      }

      await promotionalCodeService.deletePromotionalCode(id);
      return res.status(204).send();
    } catch (error) {
      if (error instanceof PromotionalCodeNotFoundError) {
        return res.status(404).json({ message: error.message });
      }
      console.error("Error deleting promotional code:", error);
      return res.status(500).json({ message: "Error al eliminar código promocional" });
    }
  });

  app.get("/api/admin/store-subscription-payments", authenticateJWT, requireFullAdmin, async (req, res) => {
    try {
      const statusRaw = String(req.query.status ?? "").trim();
      const status =
        statusRaw === "pending" || statusRaw === "completed" || statusRaw === "rejected"
          ? statusRaw
          : undefined;
      const items = await listStoreSubscriptionPaymentsForAdmin(status);
      return res.json({ items });
    } catch (e) {
      console.error("[admin] store-subscription-payments list", e);
      return res.status(500).json({ message: "No se pudieron cargar los pagos de tiendas." });
    }
  });

  app.patch(
    "/api/admin/store-subscription-payments/:reportId",
    authenticateJWT,
    requireFullAdmin,
    async (req: any, res) => {
      try {
        const reportId = req.params.reportId;
        if (reportId == null || reportId === "") {
          return res.status(400).json({ message: "reportId es requerido" });
        }
        const parsed = storeSubscriptionPaymentReviewSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          return res.status(400).json({ message: "Datos inválidos", errors: parsed.error.flatten() });
        }
        if (parsed.data.action === "reject" && (parsed.data.reason ?? "").trim().length < 3) {
          return res.status(400).json({ message: "Debes indicar el motivo del rechazo." });
        }
        const adminUserId = String(req.user?.id ?? "");
        const result = await reviewStoreSubscriptionPayment({
          reportId,
          adminUserId,
          review: parsed.data,
        });
        return res.json(result);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg === "REPORT_NOT_FOUND") return res.status(404).json({ message: "Comprobante no encontrado." });
        if (msg === "REPORT_NOT_PENDING") {
          return res.status(409).json({ message: "Este comprobante ya fue revisado." });
        }
        if (msg === "REJECT_REASON_REQUIRED") {
          return res.status(400).json({ message: "Debes indicar el motivo del rechazo." });
        }
        console.error("[admin] store-subscription-payments review", e);
        return res.status(500).json({ message: "No se pudo procesar la revisión." });
      }
    },
  );

  /** GET /api/admin/go-cancellations — Motivos de cancelación Go (solo admin completo). */
  app.get("/api/admin/go-cancellations", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? "20"), 10) || 20));
      const payload = await listGoCancellationFeedbackForAdmin({ page, limit });
      return res.json(payload);
    } catch (e: unknown) {
      console.error("[admin] go-cancellations list", e);
      return res.status(500).json({ message: "No se pudieron cargar las cancelaciones" });
    }
  });

  /** POST /api/admin/go-cancellations/:id/review — Penalizar o descartar penalización. */
  app.post("/api/admin/go-cancellations/:id/review", authenticateJWT, requireFullAdmin, async (req: any, res) => {
    try {
      const adminUserId = String(req.user?.id ?? "");
      const id = String(req.params.id ?? "");
      const action = req.body?.action === "penalty" ? "penalty" : req.body?.action === "no_penalty" ? "no_penalty" : null;
      if (!action) return res.status(400).json({ message: "Acción inválida" });
      const row = await reviewGoCancellationFeedback({
        id,
        adminUserId,
        action,
        penaltyAmount: req.body?.penaltyAmount,
      });
      return res.json({ row });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Error";
      if (msg === "Registro no encontrado") return res.status(404).json({ message: msg });
      if (msg === "Este registro ya fue revisado") return res.status(409).json({ message: msg });
      console.error("[admin] go-cancellations review", e);
      return res.status(500).json({ message: msg });
    }
  });

  console.log("✅ Admin routes registered (incl. GET /api/admin/dashboard-stats)");
}
