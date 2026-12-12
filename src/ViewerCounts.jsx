import React, { useEffect, useState } from "react";
import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, inMemoryPersistence, setPersistence, signInAnonymously } from "firebase/auth";
import { getDatabase, ref, onValue, set, increment } from "firebase/database";
import { db } from "./firebase";

let countPromise;
function countPageView() {
  if (navigator.globalPrivacyControl === true || navigator.doNotTrack === "1") return Promise.resolve();
  if (!countPromise) countPromise = (async () => {
    const name = "anonymous-viewer-count";
    const app = getApps().find(a => a.name === name) || initializeApp(getApp().options, name);
    const auth = getAuth(app);
    await setPersistence(auth, inMemoryPersistence);
    if (!auth.currentUser) await signInAnonymously(auth);
    const day = new Date().toISOString().slice(0, 10);
    await set(ref(getDatabase(app), "viewerAnalytics/daily/" + day), increment(1));
  })();
  return countPromise;
}

export function ViewerCountOptIn() {
  useEffect(() => { countPageView().catch(e => console.warn("Aggregate page count unavailable", e.code || e.message)); }, []);
  return <p className="text-xs text-zinc-400 text-center">This site counts aggregate daily page views. No location or individual visit history is recorded. Browser Do Not Track and Global Privacy Control preferences are respected.</p>;
}

export function AdminViewerCounts() {
  const [daily, setDaily] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setError(""); setDaily(null);
    return onValue(ref(db, "viewerAnalytics/daily"), snap => {
      setDaily(snap.val() || {}); setError("");
    }, e => setError(e.message));
  }, [retry]);
  const rows = Object.entries(daily || {}).sort(([a], [b]) => b.localeCompare(a)).slice(0, 30);
  return <section className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3">
    <h2 className="font-bold">Aggregate page views</h2>
    <p className="text-xs text-zinc-600">Automatic approximate page-load counts, not unique visitors or concurrent viewers. Older totals may include counts from the previous opt-in implementation. No individual visit records or location data.</p>
    <div className="rounded-lg bg-zinc-100 p-3"><p className="text-xs">Page views today (UTC)</p><p className="font-bold text-2xl">{daily === null ? "—" : daily[new Date().toISOString().slice(0,10)] || 0}</p></div>
    <h3 className="font-semibold text-sm">Recent daily totals (UTC)</h3>
    {rows.length === 0 && daily !== null && <p className="text-xs text-zinc-600">No page views recorded yet.</p>}
    {rows.map(([day, count]) => <div key={day} className="flex justify-between border-t py-2 text-sm"><span>{day}</span><span>{count}</span></div>)}
    {error && <div role="alert" className="text-red-700 text-xs"><p>{error}</p><button className="underline" type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
  </section>;
}
