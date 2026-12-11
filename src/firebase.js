import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getDatabase } from "firebase/database";
import { getStorage } from "firebase/storage";

function cleanEnv(value) {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .replace(/,+$/, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

// Direct static import.meta.env.VITE_* lookups so Vite inlines values during production builds
const firebaseConfig = {
  apiKey: cleanEnv(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: cleanEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  databaseURL: cleanEnv(import.meta.env.VITE_FIREBASE_DATABASE_URL),
  projectId: cleanEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: cleanEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: cleanEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: cleanEnv(import.meta.env.VITE_FIREBASE_APP_ID),
  measurementId: cleanEnv(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID),
};

const requiredEntries = [
  ["VITE_FIREBASE_API_KEY", firebaseConfig.apiKey],
  ["VITE_FIREBASE_AUTH_DOMAIN", firebaseConfig.authDomain],
  ["VITE_FIREBASE_DATABASE_URL", firebaseConfig.databaseURL],
  ["VITE_FIREBASE_PROJECT_ID", firebaseConfig.projectId],
];

const missingKeys = requiredEntries
  .filter(([, val]) => !val)
  .map(([key]) => key);

export const isFirebaseConfigured = missingKeys.length === 0;

if (!isFirebaseConfigured && typeof console !== "undefined") {
  console.error(
    "Missing required Vite/Vercel environment variables:",
    missingKeys.join(", ")
  );
}

const initConfig = Object.fromEntries(
  Object.entries(firebaseConfig).filter(([, val]) => Boolean(val))
);

const app = isFirebaseConfigured ? initializeApp(initConfig) : null;

export const auth = app ? getAuth(app) : null;
export const db = app ? getDatabase(app) : null;
export const storage =
  app && firebaseConfig.storageBucket ? getStorage(app) : null;
