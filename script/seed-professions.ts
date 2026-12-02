/**
 * Crea la colección `professions` con la entrada base "Otros" (idempotente).
 * Ejecutar: npm run seed:professions
 */

import "dotenv/config";
import { initializeFirebase } from "../server/firebase-admin";
import { listProfessions, seedProfessions } from "../server/professions";

async function main() {
  if (!initializeFirebase()) {
    console.error("Firebase no está configurado. Revisa el .env (FIREBASE_PROJECT_ID, etc.).");
    process.exit(1);
  }
  await seedProfessions();
  console.log("Profesiones:", (await listProfessions()).map((p) => p.name).join(", "));
  console.log("✅ Seed de profesiones completado.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
