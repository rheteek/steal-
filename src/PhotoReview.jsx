import React, { useEffect, useState } from "react";
import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, inMemoryPersistence, setPersistence, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { getDatabase, ref, get, onValue, onDisconnect, push, set, remove, update, serverTimestamp } from "firebase/database";
import { db } from "./firebase";

const root = "photoReview";
const path = (kind, uid) => root + "/" + kind + (uid ? "/" + uid : "");
const btn = "px-3 py-2 rounded-lg border text-sm font-semibold disabled:opacity-50";
const primary = btn + " bg-blue-600 border-blue-600 text-white";
const secondary = btn + " border-zinc-400";
const uidLabel = uid => uid.slice(0, 8);

function viewerServices() {
  const name = "voluntary-photo-review";
  const app = getApps().find(a => a.name === name) || initializeApp(getApp().options, name);
  return { auth: getAuth(app), db: getDatabase(app) };
}

function useData(database, target, enabled, setError, retry = 0) {
  const [value, setValue] = useState(null);
  useEffect(() => {
    setValue(null);
    if (!enabled) return;
    return onValue(ref(database, target), snap => setValue(snap.val()), e => setError(e.message));
  }, [database, target, enabled, setError, retry]);
  return value;
}

// Decode only an explicitly selected image, resize it and discard embedded metadata.
async function prepareImage(file) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error("Choose a JPEG, PNG or WebP image under 8 MB.");
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const ratio = Math.min(1, 640 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * ratio));
    canvas.height = Math.max(1, Math.round(img.height * ratio));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/jpeg", 0.65);
    if (result.length > 300000) throw new Error("Image is too large after resizing. Choose a smaller image.");
    return result;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ViewerPhotoReview() {
  const [{ auth: viewerAuth, db: viewerDb }] = useState(viewerServices);
  const [user, setUser] = useState(null);
  const invitedPage = new URLSearchParams(window.location.search).get("photoReview") === "invite";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(null);
  const [allowedRequest, setAllowedRequest] = useState(null);
  const [now, setNow] = useState(Date.now());
  const uid = user?.uid || "";
  const request = useData(viewerDb, path("requests", uid), !!uid, setError);
  const response = useData(viewerDb, path("responses", uid), !!uid, setError);
  const pending = !!request && request.expiresAt > now && !response;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => { setDraft(null); setAllowedRequest(null); }, [request?.id, uid]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    const entry = push(ref(viewerDb, path("participants", uid)));
    const unsub = onValue(ref(viewerDb, ".info/connected"), async snap => {
      if (!snap.val() || cancelled) return;
      try {
        await onDisconnect(entry).remove();
        if (cancelled) { await onDisconnect(entry).cancel(); return; }
        await set(entry, { joinedAt: serverTimestamp() });
        if (cancelled) await remove(entry);
      } catch (e) { if (!cancelled) setError(e.message); }
    });
    return () => {
      cancelled = true;
      unsub();
      remove(entry).catch(() => {});
    };
  }, [viewerDb, uid]);

  async function join(e) {
    e.preventDefault();
    if (!consent) return;
    setBusy(true); setError("");
    try {
      await setPersistence(viewerAuth, inMemoryPersistence);
      const result = await signInWithEmailAndPassword(viewerAuth, email.trim(), password);
      const invited = await get(ref(viewerDb, path("invited", result.user.uid)));
      if (invited.val() !== true) { await signOut(viewerAuth); throw new Error("This test account has not been invited by the administrator."); }
      setUser(result.user);
      setPassword("");
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function respond(status) {
    if (!pending || (status === "submitted" && (!draft || draft.id !== request.id))) return;
    setBusy(true); setError("");
    try {
      const record = { requestId: request.id, status, submittedAt: serverTimestamp() };
      if (status === "submitted") record.photo = draft.photo;
      await set(ref(viewerDb, path("responses", uid)), record);
      setDraft(null);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function leave() {
    setBusy(true); setError("");
    try {
      await remove(ref(viewerDb, path("responses", uid)));
      await remove(ref(viewerDb, path("participants", uid)));
      await signOut(viewerAuth);
      setUser(null); setConsent(false); setDraft(null);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  if (!user && !invitedPage) return null;
  return <>
    <details className="relative text-xs text-zinc-100">
      <summary className="cursor-pointer list-none rounded-full border border-zinc-700 bg-zinc-900 px-3 py-2">Photo sharing settings</summary>
      <div className="absolute right-0 top-full z-40 mt-2 w-[min(320px,85vw)] rounded-xl border border-zinc-700 bg-zinc-900 p-4 shadow-xl space-y-3">
        {!user ? <form onSubmit={join} className="space-y-3">
          <p>Invited viewers can opt in to receive optional photo requests. Watching the video does not require joining.</p>
          <label className="flex gap-2 items-start"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> I agree to appear in the photo-review participant list and receive photo requests from the stream administrator.</label>
          {consent && <>
            <input aria-label="Invited viewer email" type="email" required value={email} onChange={e => setEmail(e.target.value)} className="w-full rounded bg-zinc-800 p-2" placeholder="Invited viewer email" autoComplete="username" />
            <input aria-label="Viewer password" type="password" required value={password} onChange={e => setPassword(e.target.value)} className="w-full rounded bg-zinc-800 p-2" placeholder="Password" autoComplete="current-password" />
            <button className={primary} disabled={busy}>Allow participation</button>
          </>}
        </form> : <>
          <p>Joined as participant {uidLabel(uid)}.</p>
          <p>{response ? (response.status === "submitted" ? "Photo submitted for manual review." : "Request declined.") : pending ? "Photo request pending." : "Waiting for a request."}</p>
          <button className={secondary} disabled={busy} onClick={leave}>Leave and delete my submitted photo</button>
        </>}
        {error && !pending && <p role="alert" className="text-red-400 break-words">{error}</p>}
      </div>
    </details>
    {pending && <aside role="dialog" aria-modal="false" aria-label="Optional photo verification request" className="fixed top-4 right-4 z-[60] w-[min(360px,calc(100vw-2rem))] max-h-[85vh] overflow-auto rounded-2xl border border-zinc-600 bg-zinc-900 p-4 shadow-2xl space-y-3 text-sm text-zinc-100">
      <h2 className="font-semibold text-base">Photo verification requested</h2>
      <p className="text-zinc-300">The stream administrator is asking you to share a photo. They can see and delete the submitted image. You can decline and continue watching.</p>
      {allowedRequest !== request.id ? <div className="flex gap-2">
        <button type="button" className={primary} disabled={busy} onClick={() => setAllowedRequest(request.id)}>Allow</button>
        <button type="button" className={secondary} disabled={busy} onClick={() => respond("declined")}>Decline</button>
      </div> : <>
        <label className="block">Choose a photo to preview
          <input key={request.id} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="block mt-2 max-w-full" onChange={async e => {
            const file = e.target.files?.[0];
            setDraft(null); setError("");
            if (!file) return;
            setBusy(true);
            try { setDraft({ id: request.id, photo: await prepareImage(file) }); }
            catch (err) { setError(err.message); }
            finally { setBusy(false); }
          }} />
        </label>
        {draft?.id === request.id && <img src={draft.photo} alt="Your private preview" className="max-h-40 rounded" />}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={busy || draft?.id !== request.id} onClick={() => respond("submitted")}>Submit photo to administrator</button>
          <button type="button" className={secondary} disabled={busy} onClick={() => respond("declined")}>Decline</button>
        </div>
      </>}
      {error && <p role="alert" className="text-red-400 break-words">{error}</p>}
    </aside>}
  </>;
}

export function AdminPhotoReview() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [testStatus, setTestStatus] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());
  const participants = useData(db, path("participants"), true, setError, retry) || {};
  const requests = useData(db, path("requests"), true, setError, retry) || {};
  const responses = useData(db, path("responses"), true, setError, retry) || {};
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const ids = Array.from(new Set([...Object.keys(participants), ...Object.keys(requests), ...Object.keys(responses)]));
  async function act(uid, action) {
    setBusy(true); setError("");
    try {
      if (action === "request") {
        await set(ref(db, path("requests", uid)), {
          id: push(ref(db, root)).key,
          expiresAt: Date.now() + 5 * 60 * 1000
        });
      } else {
        await update(ref(db, root), { ["requests/" + uid]: null, ["responses/" + uid]: null });
      }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function testDatabase() {
    setTestBusy(true); setTestStatus("");
    const entry = push(ref(db, "adminDiagnostics"));
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 240; canvas.height = 96;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#e5e7eb"; ctx.fillRect(0, 0, 240, 96);
      ctx.fillStyle = "#1d4ed8"; ctx.font = "bold 18px sans-serif";
      ctx.fillText("RTDB TEST IMAGE", 20, 54);
      const photo = canvas.toDataURL("image/jpeg", 0.65);
      await set(entry, { photo });
      const result = await get(entry);
      if (result.child("photo").val() !== photo) throw new Error("Read-back did not match test image.");
      await remove(entry);
      setTestStatus("Passed: synthetic JPEG written, read back and deleted in Realtime Database.");
    } catch (e) {
      try { await remove(entry); } catch {}
      setTestStatus("Test failed: " + e.message);
    } finally { setTestBusy(false); }
  }
  async function copyInvitation() {
    try {
      await navigator.clipboard.writeText(window.location.origin + "/?photoReview=invite");
      setCopied(true);
    } catch { setError("Could not copy invitation link. Use the link shown below."); }
  }
  return <section className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3">
    <h2 className="font-bold">Active photo-review participants</h2>
    <p className="text-xs text-zinc-600">Separate from location history. Only invited viewers who explicitly joined appear here. Requests expire after five minutes; clear photos after review. Photos do not establish identity.</p>
    {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-red-800 text-sm space-y-2"><p>Photo review unavailable. { /permission.denied/i.test(error) ? "Check the deployed photoReview rules and administrator UID in Firebase." : error}</p><button type="button" className="underline" onClick={() => { setError(""); setRetry(n => n + 1); }}>Retry</button></div>}
    <div className="rounded-lg bg-zinc-100 p-3 space-y-2 text-sm">
      <p className="font-semibold">Test the photo workflow</p>
      <p className="text-xs">Use a separate invited test account. Enable Email/Password authentication, create the test account, and set its UID to true at photoReview/invited in Realtime Database. Open the invitation in a private browser and explicitly join.</p>
      <a className="text-blue-700 underline break-all" href="/?photoReview=invite" target="_blank" rel="noreferrer">{window.location.origin}/?photoReview=invite</a>
      <div className="flex gap-2 flex-wrap">
        <button type="button" className={secondary} onClick={copyInvitation}>{copied ? "Copied" : "Copy invitation link"}</button>
        <button type="button" className={secondary} disabled={testBusy} onClick={testDatabase}>{testBusy ? "Testing..." : "Test RTDB image storage"}</button>
      </div>
      {testStatus && <p role="status" className="text-xs break-words">{testStatus}</p>}
    </div>
    {!error && !ids.length && <div className="flex flex-wrap justify-between items-center gap-2 border rounded-lg p-3">
      <p className="text-sm text-zinc-500">No consenting participant online. Verify is unavailable until someone joins.</p>
      <button type="button" className={primary} disabled>Verify</button>
    </div>}
    {ids.map(uid => {
      const online = !!participants[uid];
      const request = requests[uid];
      const response = responses[uid];
      const pending = request && request.expiresAt > now && !response;
      return <div key={uid} className="border rounded-lg p-3 space-y-2">
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <span className="text-sm font-medium">Participant {uidLabel(uid)} · {online ? "Online" : "Offline"}</span>
          <div className="flex gap-2 flex-wrap">
            <button type="button" className={primary} disabled={busy || !online || !!pending || !!response} onClick={() => act(uid, "request")}>Verify (request photo)</button>
            {(request || response) && <button className={secondary} disabled={busy} onClick={() => act(uid, "clear")}>Clear request &amp; image</button>}
          </div>
        </div>
        <p className="text-xs text-zinc-600">{response ? (response.status === "submitted" ? "Submitted — manual review" : "Declined") : pending ? "Request pending" : request ? "Expired" : "No request"}</p>
        {response?.status === "submitted" && typeof response.photo === "string" && response.photo.startsWith("data:image/jpeg;base64,") && <img src={response.photo} alt="Voluntarily submitted review photo" className="max-h-48 rounded" />}
      </div>;
    })}
  </section>;
}
