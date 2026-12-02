import type { Express } from "express";
import * as XLSX from "xlsx";
import { z } from "zod";
import { authenticateJWT } from "./routes-auth";
import { FIRESTORE_COLLECTIONS, getFirestore } from "./firebase-admin";
import { requireFullAdmin } from "./middleware-roles";
import { requireStoreStaffManagement, parsePositiveIntParam } from "./store-product-auth";
import { buildStoreStaffDirectory } from "./store-staff-directory";
import { appliaStorage } from "./storage-applia";

export type Profession = { id: string; name: string };

/** PROFESSION_FIELD_ENABLED=true muestra/exige profesión en el registro y el Excel en Usuarios. */
export function isProfessionFieldEnabled(): boolean {
  return String(process.env.PROFESSION_FIELD_ENABLED ?? "").trim().toLowerCase() === "true";
}

const nameSchema = z.string().trim().min(2, "El nombre debe tener al menos 2 caracteres").max(80);
const strategySchema = z.object({
  /** "reassign": los usuarios pasan a `targetId`; "keep": conservan la profesión editada/eliminada. */
  strategy: z.enum(["reassign", "keep"]).optional(),
  targetId: z.string().trim().min(1).optional(),
});

function col() {
  const db = getFirestore();
  if (!db) throw new Error("Firestore no configurado");
  return db.collection(FIRESTORE_COLLECTIONS.PROFESSIONS);
}

const keyOf = (name: string) => name.trim().toLowerCase();

export async function listProfessions(): Promise<Profession[]> {
  const snap = await col().get();
  return snap.docs
    .map((d) => ({ id: d.id, name: String(d.data().name ?? "") }))
    .filter((p) => p.name)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function getProfession(id: string): Promise<Profession | null> {
  const d = await col().doc(id).get();
  return d.exists ? { id: d.id, name: String(d.data()?.name ?? "") } : null;
}

async function nameTaken(name: string, exceptId?: string): Promise<boolean> {
  const snap = await col().where("nameKey", "==", keyOf(name)).get();
  return snap.docs.some((d) => d.id !== exceptId);
}

async function usersWith(professionId: string) {
  const db = getFirestore()!;
  return db.collection(FIRESTORE_COLLECTIONS.USERS).where("professionId", "==", professionId).get();
}

async function patchUsers(professionId: string, patch: { [k: string]: string | null }) {
  const db = getFirestore()!;
  const snap = await usersWith(professionId);
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = db.batch();
    snap.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, patch));
    await batch.commit();
  }
}

/** Crea las profesiones base si no existen ("Otros"). Idempotente. */
export async function seedProfessions(): Promise<void> {
  for (const name of ["Otros"]) {
    if (!(await nameTaken(name))) {
      await col().add({ name, nameKey: keyOf(name), createdAt: new Date(), updatedAt: new Date() });
    }
  }
}

/** Valida la profesión del registro; devuelve los campos a guardar en el usuario. */
export async function resolveRegistrationProfession(
  professionId: string | undefined,
): Promise<{ professionId: string; profession: string } | null> {
  if (!isProfessionFieldEnabled()) return null;
  if (!professionId) throw Object.assign(new Error("La profesión es obligatoria"), { statusCode: 400 });
  const p = await getProfession(professionId);
  if (!p) throw Object.assign(new Error("Profesión inválida"), { statusCode: 400 });
  return { professionId: p.id, profession: p.name };
}

export function registerProfessionRoutes(app: Express): void {
  app.get("/api/professions", async (_req, res) => {
    if (!isProfessionFieldEnabled()) return res.json({ enabled: false, professions: [] });
    try {
      res.json({ enabled: true, professions: await listProfessions() });
    } catch (e) {
      console.error("[professions] list", e);
      res.status(500).json({ message: "No se pudieron cargar las profesiones." });
    }
  });

  const adminOnly = [authenticateJWT, requireFullAdmin];
  const disabled = (res: any) => res.status(404).json({ message: "No encontrado" });

  app.post("/api/professions", ...adminOnly, async (req, res) => {
    if (!isProfessionFieldEnabled()) return disabled(res);
    const parsed = nameSchema.safeParse(req.body?.name);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.errors[0].message });
    try {
      if (await nameTaken(parsed.data)) return res.status(409).json({ message: "Esa profesión ya existe." });
      const ref = await col().add({
        name: parsed.data,
        nameKey: keyOf(parsed.data),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      res.status(201).json({ id: ref.id, name: parsed.data });
    } catch (e) {
      console.error("[professions] create", e);
      res.status(500).json({ message: "No se pudo crear la profesión." });
    }
  });

  /** Valida la estrategia si hay usuarios afectados. Devuelve null si ya respondió al cliente. */
  async function resolveUsage(id: string, body: unknown, res: any): Promise<{ target: Profession | null } | null> {
    const count = (await usersWith(id)).size;
    if (count === 0) return { target: null };
    const parsed = strategySchema.safeParse(body ?? {});
    if (!parsed.success || !parsed.data.strategy) {
      res.status(409).json({ code: "PROFESSION_IN_USE", count, message: `Ya hay ${count} usuario(s) con esta profesión.` });
      return null;
    }
    if (parsed.data.strategy === "keep") return { target: null };
    const target = parsed.data.targetId && parsed.data.targetId !== id ? await getProfession(parsed.data.targetId) : null;
    if (!target) {
      res.status(400).json({ message: "Selecciona la nueva profesión para esos usuarios." });
      return null;
    }
    return { target };
  }

  app.patch("/api/professions/:id", ...adminOnly, async (req, res) => {
    if (!isProfessionFieldEnabled()) return disabled(res);
    const id = String(req.params.id);
    const name = nameSchema.safeParse(req.body?.name);
    if (!name.success) return res.status(400).json({ message: name.error.errors[0].message });
    try {
      if (!(await getProfession(id))) return res.status(404).json({ message: "Profesión no encontrada." });
      if (await nameTaken(name.data, id)) return res.status(409).json({ message: "Esa profesión ya existe." });
      const usage = await resolveUsage(id, req.body, res);
      if (!usage) return;
      await col().doc(id).update({ name: name.data, nameKey: keyOf(name.data), updatedAt: new Date() });
      if (usage.target) {
        await patchUsers(id, { professionId: usage.target.id, profession: usage.target.name });
      } else {
        await patchUsers(id, { profession: name.data });
      }
      res.json({ id, name: name.data });
    } catch (e) {
      console.error("[professions] update", e);
      res.status(500).json({ message: "No se pudo editar la profesión." });
    }
  });

  app.delete("/api/professions/:id", ...adminOnly, async (req, res) => {
    if (!isProfessionFieldEnabled()) return disabled(res);
    const id = String(req.params.id);
    try {
      if (!(await getProfession(id))) return res.status(404).json({ message: "Profesión no encontrada." });
      const usage = await resolveUsage(id, req.query, res);
      if (!usage) return;
      if (usage.target) await patchUsers(id, { professionId: usage.target.id, profession: usage.target.name });
      else await patchUsers(id, { professionId: null }); // "keep": conservan el nombre eliminado
      await col().doc(id).delete();
      res.json({ ok: true });
    } catch (e) {
      console.error("[professions] delete", e);
      res.status(500).json({ message: "No se pudo eliminar la profesión." });
    }
  });

  /** Excel del directorio de Usuarios de la tienda (respeta los filtros de la pantalla). */
  app.get("/api/stores/:storeId/staff/export", authenticateJWT, async (req: any, res) => {
    if (!isProfessionFieldEnabled()) return disabled(res);
    try {
      const storeId = parsePositiveIntParam(req.params.storeId);
      if (!storeId) return res.status(400).json({ message: "ID de tienda inválido." });
      const access = await requireStoreStaffManagement(String(req.user?.id ?? ""), storeId, req.user?.role);
      const q = (k: string) => (typeof req.query[k] === "string" ? (req.query[k] as string) : undefined);
      const role = q("role") === "client" || q("role") === "employee" ? (q("role") as "client" | "employee") : undefined;
      const members = await buildStoreStaffDirectory(access.store, {
        email: q("email"),
        phone: q("phone"),
        name: q("name"),
        role,
        branchId: q("branchId"),
      });
      const rows: string[][] = [["Nombre y apellido", "Correo", "Número", "Profesión"]];
      for (const m of members) {
        const u = (await appliaStorage.getUserById(m.userId)) as
          | { profession?: string; name?: string; lastName?: string }
          | undefined;
        const fullName = [u?.name, u?.lastName].filter(Boolean).join(" ").trim() || (m.name ?? "");
        rows.push([fullName, m.email, m.phone ?? "", u?.profession ?? ""]);
      }
      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws["!cols"] = [{ wch: 30 }, { wch: 32 }, { wch: 18 }, { wch: 24 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Usuarios");
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", 'attachment; filename="usuarios.xlsx"');
      res.send(buf);
    } catch (e) {
      if (e instanceof Error && e.message === "STORE_FORBIDDEN") {
        return res.status(403).json({ message: "No tienes permiso para exportar usuarios." });
      }
      console.error("[professions] export", e);
      res.status(500).json({ message: "No se pudo generar el Excel." });
    }
  });
}
