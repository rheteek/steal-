# Stream (React + Vite + Firebase)

## Local Setup

1. Install dependencies:
   `npm install`
2. Copy `.env.example` to `.env` and fill in your Firebase project keys.
3. Start development server:
   `npm run dev`
4. Open `/` for the main video screen and `/admin` for the white-and-blue admin console.

## Vercel Deployment

1. Import this folder into Vercel (Vite preset).
2. Add all `VITE_FIREBASE_*` keys under **Project Settings -> Environment Variables**.
3. Deploy — `vercel.json` handles SPA rewrites for `/admin` and adds security headers, and `vite.config.js` builds with `sourcemap: false`.

## Securing Firebase Properly

Client-side Firebase web config is still visible in browser requests at runtime, and DevTools blocking is intentionally omitted because it cannot reliably stop inspection. Protect your project at the backend instead:

- Replace `REPLACE_WITH_YOUR_ADMIN_UID` in `database.rules.json` and `storage.rules` with your Firebase Auth admin UID, then publish both rulesets.
- Rotate the API key that was previously hardcoded in `index.html` and add HTTP referrer restrictions (your Vercel domain + `localhost`) in Google Cloud Console -> APIs & Services -> Credentials.
- Optionally enable **Firebase App Check** (reCAPTCHA v3) for Realtime Database and Storage.
