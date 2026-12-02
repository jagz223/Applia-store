import type { Express } from "express";
import type { Server } from "http";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { vehicleChangeProposalSchema } from "@shared/vehicle-change-proposal";
import { isMobilityGoDriverVehicleCategorySlug } from "@shared/default-categories";
import { isGoVehicleProvider } from "@shared/provider-transport";
import { notifyFullAdminsPendingAccountChangeRequest } from "./account-change-notify-admins";
import { appliaStorage } from "./storage-applia";
import { PUBLIC_REGISTER_ROLES, normalizePhone } from "@shared/admin-user-registration";
import { resolveUserPermissions } from "./resolve-user-permissions";
import { canActAsAssociate } from "@shared/associate-role-access";
import {
  avatarCooldownRemainingMs,
  formatAvatarCooldownRemaining,
  isHostedStorageAvatarUrl,
} from "@shared/avatar-profile";
import { getIO } from "./socket";
import { notificationService } from "./services/notification.service";
import { verifyFirebaseToken } from "./firebase-admin";
import { resolveRegistrationProfession } from "./professions";
import {
  buildPasswordResetEmail,
  buildRegistrationSecurityEmail,
  getMailSender,
  getPublicAppUrl,
} from "./mail/resend-mailer";
import {
  consumeAuthEmailToken,
  createRawAuthEmailToken,
  storeAuthEmailToken,
} from "./auth-email-tokens";

// Environment variables
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

// Throw error if JWT_SECRET is not set in production
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET environment variable is required in production");
  }
  console.warn("⚠️ JWT_SECRET not set. Using development secret. DO NOT USE IN PRODUCTION!");
}

// Use a secure default only for development
const devSecret = "applia-dev-secret-change-in-production";
const effectiveSecret = JWT_SECRET || devSecret;

// ============== ESQUEMAS DE VALIDACIÓN ==============

// Schema para registro de usuario (avatar opcional; ya no se exige foto en el alta pública).
const DUPLICATE_EMAIL_MESSAGE =
  "Este correo electrónico ya está registrado. Inicia sesión si ya tienes cuenta.";
const DUPLICATE_PHONE_MESSAGE =
  "Este teléfono ya está registrado. Usa otro número o inicia sesión.";

const registerSchema = z.object({
  email: z
    .string()
    .min(1, "El correo es obligatorio")
    .email("Email inválido")
    .transform((s) => s.trim().toLowerCase()),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
  name: z.string().min(2, "El nombre debe tener al menos 2 caracteres"),
  lastName: z.string().min(2, "El apellido debe tener al menos 2 caracteres"),
  phone: z.string().min(1, "El teléfono es obligatorio").transform((s) => normalizePhone(s)),
  role: z.enum(PUBLIC_REGISTER_ROLES).default("client"),
  professionId: z.string().trim().max(64).optional(),
  avatar: z
    .string()
    .url("La URL de la imagen debe ser válida")
    .optional()
    .or(z.literal("")),
});

// Schema para login
const loginSchema = z.object({
  email: z
    .string()
    .min(1, "El correo es obligatorio")
    .email("Email inválido")
    .transform((s) => s.trim().toLowerCase()),
  password: z.string().min(1, "La contraseña es requerida"),
});

// ============== INTERFACES ==============

interface UserPayload {
  id: string;
  email: string;
  name: string;
  lastName: string;
  role: string;
  phone?: string;
}

// ============== FUNCIONES AUXILIARES ==============


function normalizeAuthProviders(raw: unknown): Array<"password" | "google" | "facebook"> {
  if (!Array.isArray(raw)) return ["password"];
  const out: Array<"password" | "google" | "facebook"> = [];
  for (const item of raw) {
    if (item === "password" || item === "google" || item === "facebook") {
      if (!out.includes(item)) out.push(item);
    }
  }
  return out.length > 0 ? out : ["password"];
}

async function buildAuthClientUser(
  user: Record<string, unknown>,
  provider: { id: number; [key: string]: unknown } | null
) {
  const role = String(user.role ?? "");
  const permissions = await resolveUserPermissions(role);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    lastName: user.lastName,
    role: user.role,
    phone: user.phone,
    avatar: user.avatar,
    avatarLastChangedAt: (user as { avatarLastChangedAt?: unknown }).avatarLastChangedAt ?? null,
    bankName: user.bankName,
    accountNumber: user.accountNumber,
    wallet: user.wallet ?? 0,
    pendingBalance: user.pendingBalance ?? 0,
    createdAt: user.createdAt,
    profileEditGrants: (user as { profileEditGrants?: unknown }).profileEditGrants ?? {},
    emailVerified: user.emailVerified === true,
    authProviders: normalizeAuthProviders(user.authProviders),
    acceptedProviderTermsOfUse: canActAsAssociate(role, permissions)
      ? user.acceptedProviderTermsOfUse === true
      : true,
    dispatchCompanyId: (user as { dispatchCompanyId?: string | null }).dispatchCompanyId ?? null,
    pendingCentralSetup: (user as { pendingCentralSetup?: boolean }).pendingCentralSetup === true,
    provider: provider ?? null,
    permissions,
  };
}

async function sendRegistrationSecurityMail(user: {
  id: string;
  email: string;
  name?: string;
}): Promise<void> {
  const verifyRaw = createRawAuthEmailToken();
  const revokeRaw = createRawAuthEmailToken();
  await Promise.all([
    storeAuthEmailToken({
      userId: user.id,
      purpose: "verify_email",
      rawToken: verifyRaw,
      ttlMs: 48 * 60 * 60 * 1000,
    }),
    storeAuthEmailToken({
      userId: user.id,
      purpose: "revoke_registration",
      rawToken: revokeRaw,
      ttlMs: 48 * 60 * 60 * 1000,
    }),
  ]);
  const base = getPublicAppUrl();
  const mail = buildRegistrationSecurityEmail({
    recipientName: String(user.name ?? "").trim() || "usuario",
    verifyUrl: `${base}/verify-email?token=${encodeURIComponent(verifyRaw)}`,
    revokeUrl: `${base}/revoke-registration?token=${encodeURIComponent(revokeRaw)}`,
  });
  await getMailSender().send({
    to: user.email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
}

// Generate JWT token
function generateToken(user: UserPayload): string {
  return jwt.sign(user, effectiveSecret, { expiresIn: JWT_EXPIRES_IN as any });
}

// Verify JWT token
function verifyToken(token: string): UserPayload | null {
  try {
    return jwt.verify(token, effectiveSecret) as UserPayload;
  } catch {
    return null;
  }
}

// Middleware para verificar JWT
export function authenticateJWT(req: any, res: any, next: any) {
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Token no proporcionado" });
  }
  
  const token = authHeader.substring(7);
  const user = verifyToken(token);
  
  if (!user) {
    return res.status(401).json({ message: "Token inválido o expirado" });
  }
  
  req.user = user;
  next();
}

/** Si hay Bearer válido, asigna `req.user`; si no, sigue sin error (para rutas públicas con contexto de rol). */
export function optionalAuthenticateJWT(req: any, _res: any, next: any) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next();
  }
  const token = authHeader.substring(7);
  const user = verifyToken(token);
  if (user) req.user = user;
  next();
}

// ============== REGISTRO DE RUTAS ==============

export async function registerAuthRoutes(
  httpServer: Server,
  app: Express
): Promise<void> {
  
  // POST /api/auth/register - Registro de nuevo usuario
  app.post("/api/auth/register", async (req, res) => {
    try {
      const data = registerSchema.parse(req.body);

      const existing = await appliaStorage.getUserByEmail(data.email);
      if (existing && !(existing as { deletedAt?: unknown }).deletedAt) {
        return res.status(409).json({ message: DUPLICATE_EMAIL_MESSAGE });
      }

      const existingPhone = await appliaStorage.getUserByPhone(data.phone, true);
      if (existingPhone) {
        return res.status(409).json({ message: DUPLICATE_PHONE_MESSAGE, field: "phone" });
      }

      const profession = await resolveRegistrationProfession(data.professionId);

      const hashedPassword = await bcrypt.hash(data.password, 10);

      const user = (await appliaStorage.createUser({
        email: data.email,
        password: hashedPassword,
        name: data.name,
        lastName: data.lastName,
        phone: data.phone,
        role: data.role,
        rating: 5,
        ratingCount: 0,
        emailVerified: false,
        authProviders: ["password"],
        ...(data.avatar?.trim() ? { avatar: data.avatar.trim() } : {}),
      })) as any;
      if (profession) await appliaStorage.updateUser(user.id, profession as any);

      const token = generateToken({
        id: user.id,
        email: user.email,
        name: user.name,
        lastName: user.lastName,
        role: user.role,
        phone: user.phone,
      });

      void sendRegistrationSecurityMail({
        id: String(user.id),
        email: String(user.email),
        name: String(user.name ?? ""),
      }).catch((err) => console.error("[mail] registration security", err));

      const provider = await appliaStorage.getProviderByUserId(user.id);
      const clientUser = await buildAuthClientUser(
        user as Record<string, unknown>,
        provider as { id: number; [key: string]: unknown } | null
      );
      res.status(201).json({
        message: "Usuario registrado exitosamente",
        token,
        user: clientUser,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Error de validación", 
          errors: error.errors 
        });
      }
      
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 400 && error instanceof Error) {
        return res.status(400).json({ message: error.message, field: "professionId" });
      }

      // Usuario duplicado (carrera entre comprobación y createUser, u otro storage)
      if (error instanceof Error) {
        if (error.message.includes("teléfono")) {
          return res.status(409).json({ message: DUPLICATE_PHONE_MESSAGE, field: "phone" });
        }
        if (error.message.includes("ya existe") || error.message.includes("ya está registrado")) {
          return res.status(409).json({ message: DUPLICATE_EMAIL_MESSAGE });
        }
      }
      
      console.error("Error en registro:", error);
      res.status(500).json({ message: "Error interno del servidor" });
    }
  });
  
  // POST /api/auth/login - Inicio de sesión
  app.post("/api/auth/login", async (req, res) => {
    try {
      const data = loginSchema.parse(req.body);
      
      // Buscar usuario
      const user = (await appliaStorage.getUserByEmail(data.email)) as any;
      
      if (!user) {
        return res.status(401).json({ message: "Credenciales inválidas" });
      }
      if ((user as { deletedAt?: unknown }).deletedAt) {
        return res.status(401).json({ message: "Credenciales inválidas" });
      }
      if ((user as { isActive?: boolean }).isActive === false) {
        return res.status(401).json({ message: "Esta cuenta fue anulada o desactivada." });
      }

      const providers = normalizeAuthProviders(user.authProviders);
      if (!providers.includes("password") || !user.password) {
        return res.status(401).json({
          message: "Esta cuenta usa Google o Facebook. Inicia sesión con ese método.",
        });
      }

      const isValidPassword = await bcrypt.compare(data.password, user.password);
      if (!isValidPassword) {
        return res.status(401).json({ message: "Credenciales inválidas" });
      }
      
      // Generar token
      const token = generateToken({
        id: user.id,
        email: user.email,
        name: user.name,
        lastName: user.lastName,
        role: user.role,
        phone: user.phone,
      });

      const provider = await appliaStorage.getProviderByUserId(user.id);
      const clientUser = await buildAuthClientUser(
        user as Record<string, unknown>,
        provider as { id: number; [key: string]: unknown } | null
      );
      res.json({
        message: "Login exitoso",
        token,
        user: clientUser,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Error de validación", 
          errors: error.errors 
        });
      }
      
      console.error("Error en login:", error);
      res.status(500).json({ message: "Error interno del servidor" });
    }
  });
  
  // GET /api/auth/me - Usuario logueado; incluye perfil de proveedor si existe (una sola llamada para saber si es proveedor).
  app.get("/api/auth/me", authenticateJWT, async (req: any, res) => {
    try {
      const user = await appliaStorage.getUserById(req.user.id);
      if (!user) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }
      const provider = await appliaStorage.getProviderByUserId(req.user.id);
      res.json(
        await buildAuthClientUser(
          user as Record<string, unknown>,
          provider as { id: number; [key: string]: unknown } | null
        )
      );
    } catch (error) {
      console.error("Error obteniendo usuario:", error);
      res.status(500).json({ message: "Error interno del servidor" });
    }
  });

  // POST /api/me/account-change-requests - Usuario solicita cambio de email/nombre/teléfono o vehículo Go
  app.post("/api/me/account-change-requests", authenticateJWT, async (req: any, res) => {
    try {
      const schema = z.union([
        z.object({
          field: z.enum(["email", "name", "phone", "recovery_questions"]),
          reason: z.string().min(3, "Describe brevemente el motivo").max(280, "Máximo 280 caracteres").transform((s) => s.trim()),
        }),
        z.object({
          field: z.literal("vehicle"),
          reason: z.string().min(3, "Describe brevemente el motivo").max(280, "Máximo 280 caracteres").transform((s) => s.trim()),
          proposal: vehicleChangeProposalSchema,
        }),
      ]);
      const data = schema.parse(req.body);
      if (data.field === "vehicle") {
        const provider = await appliaStorage.getProviderByUserId(String(req.user.id));
        if (!provider) {
          return res.status(403).json({ message: "Solo para asociados con perfil activo." });
        }
        const categories = await appliaStorage.getCategories();
        if (!isGoVehicleProvider(provider, categories)) {
          return res.status(403).json({
            message: "Solo conductores taxi o delivery pueden solicitar cambio de vehículo.",
          });
        }
        const cat = categories.find((c) => c.id === data.proposal.categoryId);
        const slug = String((cat as { slug?: string } | undefined)?.slug ?? "");
        if (!isMobilityGoDriverVehicleCategorySlug(slug)) {
          return res.status(400).json({ message: "La categoría debe ser taxi o delivery." });
        }
      }
      const created = await appliaStorage.createAccountChangeRequest(
        data.field === "vehicle"
          ? {
              userId: String(req.user.id),
              field: "vehicle",
              reason: data.reason,
              proposal: data.proposal,
            }
          : {
              userId: String(req.user.id),
              field: data.field,
              reason: data.reason,
            }
      );
      const applicantUser = (await appliaStorage.getUserById(String(req.user.id), true)) as Record<string, unknown> | null;
      const rid = Number((created as { id?: unknown }).id);
      if (Number.isFinite(rid) && rid > 0) {
        void notifyFullAdminsPendingAccountChangeRequest({
          requestId: rid,
          applicantUserId: String(req.user.id),
          applicantUser: applicantUser ?? undefined,
          field: data.field === "vehicle" ? "vehicle" : data.field,
        });
      }
      return res.status(201).json({ request: created });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Error de validación", errors: error.errors });
      }
      const msg = error instanceof Error ? error.message : "Error";
      const code = msg.includes("Ya tienes") ? 409 : 500;
      if (code === 409) return res.status(409).json({ message: msg });
      console.error("Error creating account change request:", error);
      return res.status(500).json({ message: "Error interno del servidor" });
    }
  });

  // GET /api/me/account-change-requests - Historial del usuario
  app.get("/api/me/account-change-requests", authenticateJWT, async (req: any, res) => {
    try {
      const list = await appliaStorage.getMyAccountChangeRequests(String(req.user.id));
      return res.json({ requests: list });
    } catch (error) {
      console.error("Error listing my account change requests:", error);
      return res.status(500).json({ message: "Error interno del servidor" });
    }
  });
  
  /** Limpia el número de cuenta: solo dígitos, guiones y espacios; elimina caracteres inválidos. */
  function sanitizeAccountNumber(value: string): string {
    return value.replace(/[^\d\s\-]/g, "").replace(/\s+/g, " ").trim();
  }

  // PUT /api/auth/profile - Actualizar perfil
  app.put("/api/auth/profile", authenticateJWT, async (req: any, res) => {
    try {
      const updateSchema = z.object({
        email: z
          .string()
          .email()
          .optional()
          .transform((s) => (s == null || s.trim() === "" ? undefined : s.trim().toLowerCase())),
        name: z
          .string()
          .min(2)
          .optional()
          .transform((s) => (s == null || s.trim() === "" ? undefined : s.trim())),
        lastName: z
          .string()
          .min(2)
          .optional()
          .transform((s) => (s == null || s.trim() === "" ? undefined : s.trim())),
        phone: z
          .string()
          .optional()
          .transform((s) => (s == null || String(s).trim() === "" ? undefined : normalizePhone(String(s)))),
        bankName: z.string().max(120).optional().transform((v) => (v === "" ? undefined : v?.trim())),
        accountNumber: z.string().max(40).optional().transform((v) => (v === "" ? undefined : v == null ? undefined : sanitizeAccountNumber(v))),
      });
      
      const data = updateSchema.parse(req.body);

      const current = (await appliaStorage.getUserById(req.user.id, true)) as any;
      if (!current) return res.status(404).json({ message: "Usuario no encontrado" });

      const wantsEmail = typeof data.email !== "undefined" && data.email !== (current.email ?? "");
      const wantsPhone = typeof data.phone !== "undefined" && data.phone !== (current.phone ?? "");

      // El correo no se puede cambiar desde el perfil.
      if (wantsEmail) {
        return res.status(403).json({
          message: "El correo no se puede cambiar desde la configuración.",
          field: "email",
        });
      }

      // Nombre, apellido y teléfono se pueden editar libremente.

      if (wantsPhone) {
        const existing = await appliaStorage.getUserByPhone(String(data.phone), true);
        if (existing && String((existing as any).id) !== String(req.user.id) && !(existing as any).deletedAt) {
          return res.status(409).json({ message: DUPLICATE_PHONE_MESSAGE, field: "phone" });
        }
      }

      const { email: _ignoredEmail, ...rest } = data;
      const patch: any = { ...rest };

      const updatedUser = await appliaStorage.updateUser(req.user.id, patch);
      
      if (!updatedUser) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }
      const { password: _p, ...safeUser } = updatedUser as Record<string, unknown>;
      res.json({
        message: "Perfil actualizado",
        user: safeUser,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Error de validación", 
          errors: error.errors 
        });
      }
      
      console.error("Error actualizando perfil:", error);
      res.status(500).json({ message: "Error interno del servidor" });
    }
  });

  // POST /api/auth/avatar — Actualizar foto (subida a Storage o URL externa; máximo cada 24 h).
  app.post("/api/auth/avatar", authenticateJWT, async (req: any, res) => {
    try {
      const schema = z.object({
        avatarUrl: z.string().url("URL de avatar inválida"),
      });
      const { avatarUrl } = schema.parse(req.body);
      const url = avatarUrl.trim();

      const current = (await appliaStorage.getUserById(req.user.id, true)) as Record<string, unknown> | null;
      if (!current) return res.status(404).json({ message: "Usuario no encontrado" });

      const prev = String(current.avatar ?? "").trim();
      if (prev === url) {
        return res.status(400).json({ message: "La foto seleccionada ya es tu foto actual." });
      }

      const remaining = avatarCooldownRemainingMs(
        current.avatarLastChangedAt as string | Date | null | undefined
      );
      if (remaining > 0) {
        const wait = formatAvatarCooldownRemaining(remaining);
        return res.status(429).json({
          message: `Solo puedes cambiar la foto cada 24 horas. Vuelve a intentarlo en ${wait}.`,
          cooldownRemainingMs: remaining,
        });
      }

      const isHosted = isHostedStorageAvatarUrl(url);
      if (!isHosted) {
        try {
          const parsed = new URL(url);
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return res.status(400).json({ message: "La URL debe usar http o https." });
          }
        } catch {
          return res.status(400).json({ message: "URL de avatar inválida." });
        }
      }

      const updatedUser = await appliaStorage.updateUser(req.user.id, {
        avatar: url,
        avatarLastChangedAt: new Date(),
      } as Record<string, unknown>);
      if (!updatedUser) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }

      const provider = await appliaStorage.getProviderByUserId(req.user.id);
      const { password: _p, ...safe } = updatedUser as Record<string, unknown>;
      void _p;
      res.json({
        message: "Foto de perfil actualizada",
        user: await buildAuthClientUser(
          safe,
          provider as { id: number; [key: string]: unknown } | null
        ),
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Error de validación", errors: error.errors });
      }
      console.error("Error actualizando avatar:", error);
      res.status(500).json({ message: "Error interno del servidor" });
    }
  });
  
  // PUT /api/auth/password - Cambiar contraseña
  app.put("/api/auth/password", authenticateJWT, async (req: any, res) => {
    try {
      const passwordSchema = z.object({
        currentPassword: z.string().min(1, "Contraseña actual requerida"),
        newPassword: z.string().min(6, "Nueva contraseña debe tener al menos 6 caracteres"),
      });
      
      const data = passwordSchema.parse(req.body);
      
      // Obtener usuario actual
      const user = (await appliaStorage.getUserById(req.user.id)) as any;
      
      if (!user) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }
      
      if (!user.password) {
        return res.status(400).json({
          message: "Esta cuenta no tiene contraseña local. Usa Google o Facebook, o restablece por correo si aplica.",
        });
      }
      const isValidPassword = await bcrypt.compare(data.currentPassword, user.password);
      if (!isValidPassword) {
        return res.status(401).json({ message: "Contraseña actual incorrecta" });
      }
      const hashedPassword = await bcrypt.hash(data.newPassword, 10);
      await appliaStorage.updateUserPassword(req.user.id, hashedPassword);
      await notifyPasswordChanged(req.user.id);
      res.json({ message: "Contraseña actualizada correctamente" });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Error de validación", 
          errors: error.errors 
        });
      }
      
      console.error("Error cambiando contraseña:", error);
      res.status(500).json({ message: "Error interno del servidor" });
    }
  });
  
  // POST /api/auth/accept-provider-terms-of-use — Profesional acepta el estatuto (campo `acceptedProviderTermsOfUse`).
  app.post("/api/auth/accept-provider-terms-of-use", authenticateJWT, async (req: any, res) => {
    try {
      const full = (await appliaStorage.getUserById(req.user.id)) as any;
      if (!full) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }
      const perms = await resolveUserPermissions(full.role);
      if (!canActAsAssociate(full.role, perms)) {
        return res.status(403).json({ message: "Solo los asociados deben aceptar estas condiciones" });
      }
      const updated = await appliaStorage.updateUser(req.user.id, { acceptedProviderTermsOfUse: true } as any);
      if (!updated) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }
      const provider = await appliaStorage.getProviderByUserId(req.user.id);
      const { password: _p, ...safe } = updated as Record<string, unknown>;
      void _p;
      res.json({
        message: "Condiciones de uso aceptadas",
        user: await buildAuthClientUser(
          safe,
          provider as { id: number; [key: string]: unknown } | null
        ),
      });
    } catch (error) {
      console.error("Error aceptando condiciones de prestador:", error);
      res.status(500).json({ message: "Error interno del servidor" });
    }
  });

  async function notifyPasswordChanged(userId: string): Promise<void> {
    const title = "Contraseña actualizada";
    const bodyText = "Tu contraseña fue cambiada correctamente. Si no fuiste tú, contacta a soporte de inmediato.";
    const notifData = { url: "/login", message: bodyText, title };
    const created = await appliaStorage.createNotification({
      userId,
      type: "password_changed",
      data: notifData,
    });
    const io = getIO();
    if (io) {
      io.to(`user:${userId}`).emit("notification", {
        id: (created as { id?: unknown })?.id,
        type: "password_changed",
        title,
        body: bodyText,
        data: notifData,
      });
    }
    void notificationService
      .sendPushToUser(userId, { title, body: bodyText, data: { url: "/login" } })
      .catch((err) => console.error("[push-password-changed]", err));
  }

  const socialLoginSchema = z.object({
    idToken: z.string().trim().min(20, "Token inválido"),
  });

  app.post("/api/auth/social", async (req, res) => {
    try {
      const { idToken } = socialLoginSchema.parse(req.body ?? {});
      const decoded = await verifyFirebaseToken(idToken);
      const email = String(decoded.email ?? "").trim().toLowerCase();
      if (!email) {
        return res.status(400).json({ message: "La cuenta social no incluye un correo válido." });
      }
      const firebaseUid = String(decoded.uid ?? "");
      const signInProvider = String(
        (decoded.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider ?? "",
      );
      const providerKind: "google" | "facebook" = signInProvider.includes("facebook")
        ? "facebook"
        : "google";
      const emailVerified = decoded.email_verified === true;
      const displayName = String(decoded.name ?? "").trim();
      const [firstName, ...restName] = displayName.split(/\s+/).filter(Boolean);
      const lastName = restName.join(" ") || "Usuario";

      let user = (await appliaStorage.getUserByEmail(email)) as Record<string, unknown> | undefined;
      if (user && (user as { deletedAt?: unknown }).deletedAt) {
        user = undefined;
      }

      if (!user) {
        user = (await appliaStorage.createUser({
          email,
          password: "",
          name: firstName || "Usuario",
          lastName,
          role: "client",
          emailVerified: emailVerified || true,
          authProviders: [providerKind],
          firebaseUid,
          rating: 5,
          ratingCount: 0,
        })) as Record<string, unknown>;
      } else {
        const providers = normalizeAuthProviders(user.authProviders);
        if (!providers.includes(providerKind)) providers.push(providerKind);
        const patch: Record<string, unknown> = {
          authProviders: providers,
          firebaseUid: user.firebaseUid || firebaseUid,
        };
        if (emailVerified || providerKind === "google" || providerKind === "facebook") {
          patch.emailVerified = true;
        }
        user = ((await appliaStorage.updateUser(String(user.id), patch as any)) ??
          user) as Record<string, unknown>;
      }

      if ((user as { isActive?: boolean }).isActive === false) {
        return res.status(401).json({ message: "Esta cuenta fue anulada o desactivada." });
      }

      const token = generateToken({
        id: String(user.id),
        email: String(user.email),
        name: String(user.name ?? ""),
        lastName: String(user.lastName ?? ""),
        role: String(user.role ?? "client"),
        phone: user.phone != null ? String(user.phone) : undefined,
      });
      const provider = await appliaStorage.getProviderByUserId(String(user.id));
      return res.json({
        message: "Login social exitoso",
        token,
        user: await buildAuthClientUser(
          user,
          provider as { id: number; [key: string]: unknown } | null,
        ),
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Datos inválidos", errors: error.errors });
      }
      console.error("[auth] social", error);
      return res.status(401).json({ message: "No se pudo iniciar sesión con la cuenta social." });
    }
  });

  app.post("/api/auth/verify-email", async (req, res) => {
    try {
      const token = String(req.body?.token ?? req.query?.token ?? "").trim();
      if (!token) return res.status(400).json({ message: "Token inválido." });
      const consumed = await consumeAuthEmailToken({ purpose: "verify_email", rawToken: token });
      if (!consumed) {
        return res.status(400).json({ message: "El enlace no es válido o ya expiró." });
      }
      const updated = await appliaStorage.updateUser(consumed.userId, { emailVerified: true } as any);
      if (!updated) return res.status(404).json({ message: "Usuario no encontrado." });
      return res.json({ message: "Correo confirmado correctamente." });
    } catch (error) {
      console.error("[auth] verify-email", error);
      return res.status(500).json({ message: "No se pudo verificar el correo." });
    }
  });

  app.post("/api/auth/revoke-registration", async (req, res) => {
    try {
      const token = String(req.body?.token ?? req.query?.token ?? "").trim();
      if (!token) return res.status(400).json({ message: "Token inválido." });
      const consumed = await consumeAuthEmailToken({
        purpose: "revoke_registration",
        rawToken: token,
      });
      if (!consumed) {
        return res.status(400).json({ message: "El enlace no es válido o ya expiró." });
      }
      await appliaStorage.updateUser(consumed.userId, {
        isActive: false,
        deletedAt: new Date(),
      } as any);
      return res.json({ message: "Registro anulado. La cuenta quedó desactivada." });
    } catch (error) {
      console.error("[auth] revoke-registration", error);
      return res.status(500).json({ message: "No se pudo anular el registro." });
    }
  });

  app.post("/api/auth/resend-verification", authenticateJWT, async (req: any, res) => {
    try {
      const user = (await appliaStorage.getUserById(req.user.id)) as Record<string, unknown> | null;
      if (!user) return res.status(404).json({ message: "Usuario no encontrado." });
      if (user.emailVerified === true) {
        return res.json({ message: "Tu correo ya está verificado." });
      }
      await sendRegistrationSecurityMail({
        id: String(user.id),
        email: String(user.email),
        name: String(user.name ?? ""),
      });
      return res.json({ message: "Te enviamos un nuevo correo de verificación." });
    } catch (error) {
      console.error("[auth] resend-verification", error);
      return res.status(500).json({ message: "No se pudo reenviar el correo." });
    }
  });

  const forgotPasswordSchema = z.object({
    email: z
      .string()
      .min(1)
      .email()
      .transform((s) => s.trim().toLowerCase()),
  });

  app.post("/api/auth/forgot-password", async (req, res) => {
    const generic = {
      message:
        "Si la cuenta existe y puede recuperar por correo, te enviamos un enlace. Revisa tu bandeja.",
    };
    try {
      const { email } = forgotPasswordSchema.parse(req.body ?? {});
      const user = (await appliaStorage.getUserByEmail(email)) as Record<string, unknown> | undefined;
      if (!user || (user as { deletedAt?: unknown }).deletedAt) {
        return res.status(200).json(generic);
      }
      const providers = normalizeAuthProviders(user.authProviders);
      const hasPassword = providers.includes("password") && Boolean(user.password);
      if (!hasPassword) {
        return res.status(200).json({
          message:
            "Esta cuenta inicia sesión con Google o Facebook. Usa ese método; no hay contraseña local.",
        });
      }
      if (user.emailVerified !== true) {
        return res.status(400).json({
          message:
            "Debes confirmar tu correo antes de restablecer la contraseña. Revisa el correo de registro o inicia sesión y reenvía la verificación.",
        });
      }
      const rawToken = createRawAuthEmailToken();
      await storeAuthEmailToken({
        userId: String(user.id),
        purpose: "password_reset",
        rawToken,
        ttlMs: 60 * 60 * 1000,
      });
      const resetUrl = `${getPublicAppUrl()}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const mail = buildPasswordResetEmail({
        recipientName: String(user.name ?? "").trim() || "usuario",
        resetUrl,
      });
      await getMailSender().send({
        to: String(user.email),
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
      return res.status(200).json(generic);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Correo inválido", errors: error.errors });
      }
      console.error("[auth] forgot-password", error);
      return res.status(500).json({ message: "No se pudo procesar la solicitud." });
    }
  });

  const resetPasswordSchema = z.object({
    token: z.string().trim().min(16),
    newPassword: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const { token, newPassword } = resetPasswordSchema.parse(req.body ?? {});
      const consumed = await consumeAuthEmailToken({ purpose: "password_reset", rawToken: token });
      if (!consumed) {
        return res.status(401).json({ message: "El enlace expiró o no es válido. Solicita uno nuevo." });
      }
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await appliaStorage.updateUserPassword(consumed.userId, hashedPassword);
      const current = (await appliaStorage.getUserById(consumed.userId)) as Record<string, unknown> | null;
      if (current) {
        const providers = normalizeAuthProviders(current.authProviders);
        if (!providers.includes("password")) providers.push("password");
        await appliaStorage.updateUser(consumed.userId, { authProviders: providers } as any);
      }
      await notifyPasswordChanged(consumed.userId);
      return res.status(200).json({ message: "Contraseña actualizada. Ya puedes iniciar sesión." });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Datos inválidos", errors: error.errors });
      }
      console.error("[auth] reset-password", error);
      return res.status(500).json({ message: "No se pudo restablecer la contraseña." });
    }
  });

  // POST /api/auth/logout - Cerrar sesión (invalidar token en cliente)
  app.post("/api/auth/logout", authenticateJWT, async (req, res) => {
    // En una implementación robusta, blacklistearíamos el token
    res.json({ message: "Sesión cerrada correctamente" });
  });

  // DELETE /api/auth/account - Eliminar cuenta de usuario
  app.delete("/api/auth/account", authenticateJWT, async (req: any, res) => {
    try {
      const userId = req.user.id;
      
      // Eliminar el usuario de storage
      await appliaStorage.deleteUser(userId);
      
      res.json({ message: "Cuenta eliminada correctamente" });
    } catch (error) {
      console.error("Error eliminando cuenta:", error);
      res.status(500).json({ message: "Error interno del servidor al eliminar la cuenta" });
    }
  });
  
  // POST /api/auth/seed-admin - Crear usuario administrador (solo para desarrollo)
  app.post("/api/auth/seed-admin", async (req, res) => {
    try {
      // Verificar secret key para protección
      const secretKey = req.headers["x-admin-key"];
      if (secretKey !== "applia-admin-secret-2024" && process.env.NODE_ENV === "production") {
        return res.status(403).json({ message: "Forbidden" });
      }
      
      // Verificar si ya existe
      const existing = (await appliaStorage.getUserByEmail("admin@applia.com")) as any;
      if (existing) {
        return res.json({ message: "Admin user already exists", user: { email: existing.email, role: existing.role } });
      }
      
      // Crear admin
      const hashedPassword = await bcrypt.hash("admin123456", 10);
      const admin = (await appliaStorage.createUser({
        email: "admin@applia.com",
        password: hashedPassword,
        name: "Administrador",
        lastName: "Applia",
        phone: "+593999999999",
        role: "admin",
      })) as any;
      
      const token = generateToken({
        id: admin.id,
        email: admin.email,
        name: admin.name,
        lastName: admin.lastName,
        role: admin.role,
        phone: admin.phone,
      });
      
      res.status(201).json({
        message: "Admin user created successfully",
        token,
        user: {
          id: admin.id,
          email: admin.email,
          name: admin.name,
          lastName: admin.lastName,
          role: admin.role,
        },
      });
    } catch (error) {
      console.error("Error creating admin:", error);
      res.status(500).json({ message: "Error creating admin user" });
    }
  });
  
  console.log("✅ JWT Authentication routes registered");
}
