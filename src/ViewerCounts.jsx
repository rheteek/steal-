import React, { useEffect, useRef, useState } from "react";
import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, inMemoryPersistence, setPersistence, signInAnonymously, signOut } from "firebase/auth";
import { getDatabase, ref, onValue, onDisconnect, set, remove, runTransaction } from "firebase/database";
import { db } from "./firebase";

function services() {
  const name = "anonymous-viewer-count";
  const app = getApps().find(a => a.name === name) || initializeApp(getApp().options, name);
  return { auth: getAuth(app), db: getDatabase(app) };
}

export function ViewerCountOptIn() {
  const [svc] = useState(services);
  const [uid, setUid] = useState("");
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const joinedDay = useRef(false);
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    const entry = ref(svc.db, "viewerAnalytics/online/" + uid);
    const unsub = onValue(ref(svc.db, ".info/connected"), async snap => {
      if (cancelled) return;
      if (!snap.val()) { setConnected(false); return; }
      try {
        await onDisconnect(entry).remove();
        if (cancelled) return;
        await set(entry, true);
        if (cancelled) { await remove(entry); return; }
        setConnected(true);
        if (!joinedDay.current) {
          joinedDay.current = true;
          const day = new Date().toISOString().slice(0, 10);
          try {
            await runTransaction(ref(svc.db, "viewerAnalytics/daily/" + day), count => (typeof count === "number" ? count : 0) + 1, { applyLocally: false });
          } catch (e) {
            if (!cancelled) setError("Online count is enabled, but daily total could not be updated: " + e.message);
          }
        }
      } catch (e) { if (!cancelled) setError(e.message); }
    });
    return () => {
      cancelled = true;
      unsub();
      remove(entry).catch(() => {});
    };
  }, [svc, uid]);
  async function join() {
    setBusy(true); setError("");
    try {
      await setPersistence(svc.auth, inMemoryPersistence);
      const result = await signInAnonymously(svc.auth);
      joinedDay.current = false;
      setUid(result.user.uid);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function leave() {
    setBusy(true); setError("");
    try {
      await remove(ref(svc.db, "viewerAnalytics/online/" + uid));
      setUid(""); setConnected(false);
      await signOut(svc.auth);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <section className="rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-xs text-zinc-300 space-y-2">
    <p>Optional anonymous viewer count. Share only that this page is open and increment a daily total. No location, photo, or device details are collected by this feature. You can watch without joining.</p>
    <button type="button" disabled={busy} onClick={uid ? leave : join} className="rounded-lg bg-zinc-700 px-3 py-2 text-white disabled:opacity-50">{busy ? "Working..." : uid ? "Stop counting this session" : "Include me in viewer count"}</button>
    {uid && <p>{connected ? "Included in live count." : "Waiting for Firebase connection."} Daily aggregate totals do not identify you and are not removed when you leave.</p>}
    {error && <p role="alert" className="text-red-400 break-words">{error}</p>}
  </section>;
}

export function AdminViewerCounts() {
  const [online, setOnline] = useState(null);
  const [daily, setDaily] = useState(null);
  const [errors, setErrors] = useState({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setErrors({}); setOnline(null); setDaily(null);
    const watch = (key, receive) => onValue(ref(db, "viewerAnalytics/" + key), snap => {
      receive(snap.val() || {});
      setErrors(prev => ({ ...prev, [key]: null }));
    }, e => setErrors(prev => ({ ...prev, [key]: e.message })));
    const a = watch("online", setOnline);
    const b = watch("daily", setDaily);
    return () => { a(); b(); };
  }, [retry]);
  const rows = Object.entries(daily || {}).sort(([a], [b]) => b.localeCompare(a)).slice(0, 30);
  return <section className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3">
    <h2 className="font-bold">Anonymous viewer counts</h2>
    <p className="text-xs text-zinc-600">Opt-in only. These are approximate session counts, not unique visitors. No location or individual visit history.</p>
    <div className="grid grid-cols-2 gap-3">
      <div className="rounded-lg bg-zinc-100 p-3"><p className="text-xs">Currently online</p><p className="font-bold text-2xl">{online === null ? "—" : Object.keys(online).length}</p></div>
      <div className="rounded-lg bg-zinc-100 p-3"><p className="text-xs">Daily joins (UTC today)</p><p className="font-bold text-2xl">{daily === null ? "—" : daily[new Date().toISOString().slice(0,10)] || 0}</p></div>
    </div>
    <h3 className="font-semibold text-sm">Recent daily totals (UTC)</h3>
    {rows.length === 0 && daily !== null && <p className="text-xs text-zinc-600">No opted-in sessions recorded yet.</p>}
    {rows.map(([day, count]) => <div key={day} className="flex justify-between border-t py-2 text-sm"><span>{day}</span><span>{count}</span></div>)}
    {Object.values(errors).some(Boolean) && <div role="alert" className="text-red-700 text-xs"><p>{Object.values(errors).filter(Boolean).join(" · ")}</p><button className="underline" type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
  </section>;
}
