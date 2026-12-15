import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

export const project = "faculty-schedules-be0e9";
export const localProject = "demo-faculty-schedules";

export function services() {
  let app = getApps()[0];
  const { FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST, VERCEL } = process.env;
  if (FIRESTORE_EMULATOR_HOST || FIREBASE_AUTH_EMULATOR_HOST) {
    if (
      VERCEL ||
      FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
      FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099"
    )
      throw new Error("Incomplete emulator configuration");
    app ??= initializeApp({ projectId: localProject });
  } else if (!app) {
    const key = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "{}");
    if (key.project_id !== project) throw new Error("Unexpected Firebase project");
    key.private_key = key.private_key.replace(/\\n/g, "\n");
    app = initializeApp({ projectId: project, credential: cert(key) });
  }
  return { db: getFirestore(app), auth: getAuth(app) };
}
