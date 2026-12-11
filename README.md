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

## Optional photo review

- Enable Firebase Email/Password authentication. Create a separate invited viewer account (never share admin credentials). In Realtime Database, set `photoReview/invited/<VIEWER_UID>` to boolean `true` using the Firebase Console.
- Replace the admin UID placeholder in the rules and publish the reviewed Realtime Database rules. Test using separate browser profiles and test accounts.
- The viewer voluntarily joins from the main page. The administrator can request a photo from the separate photo-review panel. The viewer chooses a file, previews it, and explicitly submits or declines. No camera access or location data is used by this feature.
- Requests expire in five minutes. Clear the request and image after manual review; the viewer can also leave and delete their submission. Expiration does not automatically delete previously submitted photos. Do not use this as proof of identity.
- Before production, test rules with the Firebase Emulator, implement a retention limit and scheduled deletion, and verify access isolation and disconnect/reconnect behavior. The existing location feature is separate and unchanged.

## Shared video troubleshooting

- Main page reads only `settings/video`; this exact path must have public read permission, while writes must remain restricted to the administrator UID. Do not grant global read/write access.
- Publish the rules in the Realtime Database console for the exact database URL configured in Vercel. GitHub merges do not publish Firebase rules. Check App Check enforcement and authorized deployment configuration if reads still fail.
- After publishing a public or unlisted embeddable YouTube URL, confirm the record exists at `settings/video`, then open the deployed root in a separate browser profile. The selected video is shared, but playback time is independent; autoplay may require muted playback or a user gesture.
- Photo-review settings are collapsed when no request is pending. Participation, photo submission and location sharing remain voluntary. No changes to precise location collection were made.

## Photo request popup and local GPS diagnostic

The viewer photo-sharing settings are in the video header. Invited viewers explicitly opt in, then receive an optional popup when the administrator clicks Verify in the active photo-review participants panel. Allow opens photo selection; the image is uploaded only after preview and explicit submission. The admin can clear it. The local GPS test in the admin dashboard displays the current device's coordinates and accuracy only, with no database writes. Existing remote location collection is unchanged. Deploy the reviewed photoReview rules with the actual admin UID, not open database rules. Build and live Firebase tests are still required.

## Public player and invited photo review

The normal public player no longer displays the photo-review login. Send an invited participant the main-page URL with `?photoReview=invite` to expose the voluntary participation form. After they opt in, the request appears at the top of the screen; explicit photo selection and submission are still required. The admin panel now reports missing permissions with a retry control.

The standalone `firebase-public-video-photo-review.rules.json` is a restricted example for public video and invited photo review only. It intentionally omits location collection and other custom database nodes. Do not replace an existing ruleset blindly: review and merge only the relevant settings/video and photoReview sections in the Firebase Console. The example uses the supplied administrator UID. Existing GPS/visitor history implementation is unchanged. No live Firebase or build testing was performed.
