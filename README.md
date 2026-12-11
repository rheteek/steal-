# Stream

React + Vite + Firebase. Set VITE_FIREBASE_* environment variables in Vercel. The public player reads settings/video, and only the administrator can publish video settings.

## Setup for this branch

1. Enable Anonymous and Email/Password sign-in in Firebase Authentication. Anonymous is only used for optional aggregate viewer counts; the public video does not require sign-in.
2. Back up the current Firebase database and rules. Publish database.rules.json in Realtime Database Rules for this project. It contains the administrator UID supplied by the owner. If using video file uploads, publish storage.rules in Storage Rules separately.
3. Deploy the reviewed branch. Use the main page in a separate browser profile, click Include me in viewer count, and check the aggregate counts in /admin. Counts are approximate, client-reported and not suitable for billing or abuse-sensitive metrics. Daily counts use UTC and count opted-in sessions, not unique people.
4. Photo review is separate: create an invited test viewer account, set photoReview/invited/<VIEWER_UID> to boolean true, then open /?photoReview=invite and voluntarily join. Admin can request a photo, the participant can decline or select and preview a file before explicitly submitting, and the administrator can clear the photo. No automatic camera capture. Delete submitted photos promptly; request expiry is not automatic image deletion.
5. The old remote location collection is disabled, including the legacy presence and locationHistory paths. Existing records are not automatically deleted; the administrator may remove them. A local GPS diagnostic is available without uploading coordinates.

Do not enable public access to photos or user records. Build and live Firebase/emulator verification are required before production. Existing custom database nodes not listed in the full rules will be denied by default.
