/**
 * Arranque del servidor Express.
 * - Carga variables de entorno con dotenv.
 * - Configura parsing JSON y URL-encoded, capturando rawBody para verificaciones.
 * - Registra rutas de la API y manejo de errores.
 * - En producción sirve el cliente desde dist/public; en desarrollo integra Vite.
 * Variables:
 * - PORT: puerto de escucha (default 5000)
 * - NODE_ENV: 'production' | 'development'
 */
import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import helmet from "helmet";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { initializeSocket } from "./socket";
import { initializeFirebase, isFirebaseConfigured } from "./firebase-admin";
import { setAppliaStorage } from "./storage-applia";
import { getFirestoreStorage } from "./storage-firestore";
import {
  createApiRateLimiter,
  createAuthRateLimiter,
  createCheckoutRateLimiter,
} from "./security/request-rate-limit";

const app = express();
const httpServer = createServer(app);

app.set("trust proxy", 1);
// URL con %-encoding inválido: evita el 500 de decodeURIComponent más abajo.
app.use((req, res, next) => {
  try {
    decodeURIComponent(req.path);
    next();
  } catch {
    res.status(400).type("text/plain").send("URL inválida");
  }
});
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    // Con "same-origin" (default) el popup de Google/Facebook no puede responderle a la página.
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  }),
);
app.use("/api", createApiRateLimiter());
app.use(
  [
    "/api/auth/login",
    "/api/auth/register",
    "/api/auth/social",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/auth/verify-email",
    "/api/auth/revoke-registration",
    "/api/auth/resend-verification",
  ],
  createAuthRateLimiter(),
);
app.use("/api/stores/:storeId/cart/checkout", createCheckoutRateLimiter());

initializeSocket(httpServer);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    limit: "15mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

export function log(message: string, source = "express") {
  /** Formatea línea de log con hora y origen */
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  /** Middleware de logging de respuestas JSON bajo /api con duración */
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Initialize Firebase (if credentials are configured)
  initializeFirebase();
  // Todo el almacenamiento en Firestore cuando Firebase está configurado (sin híbrido)
  if (isFirebaseConfigured()) {
    const firestoreStorage = getFirestoreStorage();
    setAppliaStorage(firestoreStorage);
    try {
      const purged = await firestoreStorage.purgeRetiredCategoryDocuments();
      if (purged.removed.length > 0) {
        log(`Categorías retiradas eliminadas de Firestore: ${purged.removed.join(", ")}`);
      }
    } catch (e) {
      console.warn("[startup] No se pudieron purgar categorías retiradas:", e);
    }
    const projectId = process.env.FIREBASE_PROJECT_ID || "(no set)";
    log(`Firestore en uso: proyecto "${projectId}" (cuenta: ${process.env.FIREBASE_CLIENT_EMAIL || "?"})`);
    const { bootstrapActiveMobilityRidesFromFirestore } = await import("./mobility-active-rides-boot");
    await bootstrapActiveMobilityRidesFromFirestore();
    const { bootstrapGoDriverPresenceFromFirestore } = await import("./go-driver-presence-store");
    const presenceCount = await bootstrapGoDriverPresenceFromFirestore();
    if (presenceCount > 0) {
      log(`[go-presence] Conductores con presencia reciente restaurados: ${presenceCount}`);
    }
    const { startPublicPromotionalCodeNotificationScheduler } = await import("./public-promotional-code-notify");
    startPublicPromotionalCodeNotificationScheduler();
  } else {
    log("Firestore no configurado — almacenamiento en memoria (usuarios, wallet y reservas se pierden al reiniciar el servidor)");
    const { startPublicPromotionalCodeNotificationScheduler } = await import("./public-promotional-code-notify");
    startPublicPromotionalCodeNotificationScheduler();
  }

  await registerRoutes(httpServer, app);

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    console.error("Internal Server Error:", err);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  // Nunca pasar /api a Vite: si ninguna ruta respondió, devolver 404 JSON
  app.use((req, res, next) => {
    if (!req.path.startsWith("/api")) return next();
    if (res.headersSent) return;
    log(`[API] No route matched, returning 404: ${req.method} ${req.path}`);
    res.status(404).json({ message: "API route not found", path: req.path });
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(port, () => {
    log(`serving on port ${port}`);
    log("🔔 Socket.IO listo para notificaciones en tiempo real");
  });
})();
