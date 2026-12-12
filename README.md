# Stream

React + Vite + Firebase. Set VITE_FIREBASE_* environment variables in Vercel. The public player reads settings/video, and only the administrator can publish video settings.

## Setup for this branch

1. Enable Anonymous and Email/Password sign-in in Firebase Authentication. Anonymous is only used for aggregate page-view counts; the public video does not require sign-in.
2. Back up the current Firebase database and rules. Publish database.rules.json in Realtime Database Rules for this project. It contains the administrator UID supplied by the owner. If using video file uploads, publish storage.rules in Storage Rules separately.
3. Deploy the reviewed branch. Use the main page in a separate browser profile, check the aggregate counts in /admin. Counts are approximate, client-reported and not suitable for billing or abuse-sensitive metrics. Daily counts use UTC and count page loads, not unique people.
4. Photo review is separate: create an invited test viewer account, set photoReview/invited/<VIEWER_UID> to boolean true, then open /?photoReview=invite and voluntarily join. Admin can request a photo, the participant can decline or select and preview a file before explicitly submitting, and the administrator can clear the photo. No automatic camera capture. Delete submitted photos promptly; request expiry is not automatic image deletion.
5. The old remote location collection is disabled, including the legacy presence and locationHistory paths. Existing records are not automatically deleted; the administrator may remove them. A local GPS diagnostic is available without uploading coordinates.

Do not enable public access to photos or user records. Build and live Firebase/emulator verification are required before production. Existing custom database nodes not listed in the full rules will be denied by default.

Automatic aggregate page views do not require a button. Privacy preferences (Do Not Track and Global Privacy Control) are respected. The previous online presence count has been retired. Photos are stored as compressed JPEG data strings in Realtime Database, not Cloud Storage.

## Photo-review diagnostic

Publish the matching database.rules.json before testing. In /admin, Test RTDB image storage writes a synthetic JPEG to an admin-only diagnostic path, reads it back, and deletes it. This does not test viewer permissions or the photo request end-to-end. The Verify control is disabled until an explicitly opted-in invited participant is connected. Use the displayed invitation link and a separate invited test account. No remote location collection is added.
