import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  MapPin,
  Navigation,
  Globe,
  Video,
  Upload,
  Trash2,
  Play,
  VolumeX,
  Repeat,
  Sparkles,
  LogOut,
  LogIn,
  ExternalLink,
  Lock,
  Mail,
  Eye,
  EyeOff,
  Clock,
  Monitor,
  Smartphone,
  Users,
  History,
  CheckCircle2,
  AlertCircle,
  X,
  Copy,
  Check,
  Link2,
  Type,
  FileVideo,
  Radio,
  Map,
  Crosshair,
  Tv,
} from "lucide-react";
import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
} from "firebase/auth";
import { ref, set, remove, onValue, onDisconnect } from "firebase/database";
import {
  ref as storageRef,
  uploadBytesResumable,
  getDownloadURL,
} from "firebase/storage";
import { auth, db, storage, isFirebaseConfigured } from "./firebase";
import { ViewerPhotoReview, AdminPhotoReview } from "./PhotoReview";

const STORAGE_KEYS = {
  ambient: "stream_ambient_mode",
  sessionId: "stream_viewer_sid",
  consent: "stream_location_consent",
};

function safeStorageGet(store, key, fallback = null) {
  try {
    const val = store?.getItem(key);
    return val === null || val === undefined ? fallback : val;
  } catch {
    return fallback;
  }
}

function safeStorageSet(store, key, value) {
  try {
    store?.setItem(key, value);
  } catch {
    // Ignore storage restriction errors
  }
}

function isAdminRoute() {
  const path = (window.location.pathname.replace(/\/+$/, "") || "/").toLowerCase();
  const hash = window.location.hash.replace(/\/+$/, "").toLowerCase();
  return path === "/admin" || hash === "#/admin" || hash === "#admin";
}

function isMainRoute() {
  if (isAdminRoute()) return false;
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const hash = window.location.hash.replace(/\/+$/, "").toLowerCase();
  return path === "/" && (hash === "" || hash === "#" || hash === "#/");
}

function isSafeHttpUrl(raw) {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function extractYouTubeId(url) {
  try {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split("/").filter(Boolean);
    let id = null;
    if (host === "youtu.be") id = parts[0];
    else if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com"].includes(host)) {
      if (parts[0] === "watch") id = parsed.searchParams.get("v");
      else if (["embed", "shorts", "live", "v"].includes(parts[0])) id = parts[1];
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id || "") ? id : null;
  } catch { return null; }
}

function extractDriveId(url) {
  if (!url) return null;
  const match = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

function detectSourceType(url) {
  if (!url || !isSafeHttpUrl(url)) return null;
  if (extractYouTubeId(url)) return "YouTube";
  if (extractDriveId(url)) return "Google Drive";
  return "Direct Video";
}

function detectDevice() {
  const ua = navigator.userAgent || "";
  let os = "Desktop";
  if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/EdgA?|Edge/i.test(ua)) browser = "Edge";
  else if (/SamsungBrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/Chrome|CriOS/i.test(ua)) browser = "Chrome";
  else if (/Firefox|FxiOS/i.test(ua)) browser = "Firefox";
  else if (/Safari/i.test(ua)) browser = "Safari";
  return `${os} • ${browser}`;
}

function isMobileDevice(deviceStr = "") {
  return /Android|iOS|iPhone|iPad/i.test(deviceStr);
}

function formatElapsed(ts, now) {
  if (!ts) return "Just now";
  const secs = Math.max(0, Math.floor((now - ts) / 1000));
  if (secs < 10) return "Just now";
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function formatDateTime(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatBytes(bytes) {
  if (!bytes) return "";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function isMainScreenRecord(item) {
  return Boolean(item) && item.page === "/" && !item.isAdmin;
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}&zoom=18`,
      { headers: { Accept: "application/json" } }
    );
    if (res.ok) {
      const d = await res.json();
      const a = d.address || {};
      const compact = [
        a.road || a.neighbourhood || a.suburb || a.village,
        a.city || a.town || a.county || a.state_district,
        a.state,
        a.country_code ? a.country_code.toUpperCase() : a.country,
      ].filter(Boolean);
      if (compact.length) return compact.join(", ");
      if (d.display_name) return d.display_name;
    }
  } catch {
    // Fallback below
  }

  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
        lat
      )}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`
    );
    if (res.ok) {
      const d = await res.json();
      const parts = [
        d.locality || d.city,
        d.principalSubdivision,
        d.countryCode,
      ].filter(Boolean);
      if (parts.length) return parts.join(", ");
    }
  } catch {
    // Fallback below
  }

  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

async function fetchApproxIpLocation() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Unknown";

  try {
    const r = await fetch("https://get.geojs.io/v1/ip/geo.json");
    if (r.ok) {
      const d = await r.json();
      const parts = [d.city, d.region, d.country_code || d.country].filter(
        Boolean
      );
      return {
        source: "IP",
        location: parts.length ? parts.join(", ") : `Timezone: ${tz}`,
        lat: Number.isFinite(Number(d.latitude)) ? Number(d.latitude) : null,
        lng: Number.isFinite(Number(d.longitude)) ? Number(d.longitude) : null,
        accuracy: null,
        timezone: d.timezone || tz,
      };
    }
  } catch {
    // Try secondary provider
  }

  try {
    const r = await fetch("https://ipwho.is/");
    if (r.ok) {
      const d = await r.json();
      if (d.success) {
        const parts = [d.city, d.region, d.country_code || d.country].filter(
          Boolean
        );
        return {
          source: "IP",
          location: parts.length ? parts.join(", ") : `Timezone: ${tz}`,
          lat: Number.isFinite(Number(d.latitude)) ? Number(d.latitude) : null,
          lng: Number.isFinite(Number(d.longitude)) ? Number(d.longitude) : null,
          accuracy: null,
          timezone: d.timezone?.id || tz,
        };
      }
    }
  } catch {
    // Fall back to timezone
  }

  return {
    source: "IP",
    location: `Timezone: ${tz}`,
    lat: null,
    lng: null,
    accuracy: null,
    timezone: tz,
  };
}

function LocalGpsTest() {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function test() {
    setResult(null); setError("");
    if (!window.isSecureContext || !navigator.geolocation) {
      setError("GPS requires HTTPS and a browser with geolocation support."); return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(pos => {
      setResult({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
      setBusy(false);
    }, err => {
      setError(err.code === 1 ? "Location permission denied. Check browser and OS permissions." : err.code === 2 ? "Location unavailable on this device." : "Location request timed out.");
      setBusy(false);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }
  return <section className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-2">
    <h2 className="font-bold">Test this device's GPS</h2>
    <p className="text-xs text-zinc-600">One-time local diagnostic. Coordinates are displayed only here, not saved or transmitted by this test.</p>
    <button type="button" disabled={busy} onClick={test} className="rounded-lg bg-blue-600 px-3 py-2 text-white text-sm disabled:opacity-50">{busy ? "Checking GPS..." : "Check my location"}</button>
    {result && <div className="text-sm">Latitude: {result.lat.toFixed(6)} · Longitude: {result.lng.toFixed(6)} · Accuracy: ±{Math.round(result.accuracy)} m</div>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}

function VideoPlayer({
  data,
  loading = false,
  errorText = "",
  isPreview = false,
  ambientEnabled = true,
}) {
  const mainVideoRef = useRef(null);
  const ambientVideoRef = useRef(null);
  const ytIframeRef = useRef(null);
  const [showUnmute, setShowUnmute] = useState(false);
  const [showTapToPlay, setShowTapToPlay] = useState(false);

  const hasValidUrl = Boolean(data?.url && isSafeHttpUrl(data.url));
  const ytId = hasValidUrl ? extractYouTubeId(data.url) : null;
  const driveId = hasValidUrl ? extractDriveId(data.url) : null;
  const isDirect = hasValidUrl && !ytId && !driveId;

  const wantAutoplay = !isPreview && Boolean(data?.autoplay);
  const wantMuted = !isPreview && Boolean(data?.muted);
  const loop = Boolean(data?.loop);

  useEffect(() => {
    setShowTapToPlay(false);
    setShowUnmute(Boolean(ytId && wantAutoplay && !wantMuted));
  }, [data?.url, ytId, wantAutoplay, wantMuted, loop]);

  useEffect(() => {
    const mainEl = mainVideoRef.current;
    const ambEl = ambientVideoRef.current;
    if (!isDirect || isPreview || !mainEl || !ambEl) return;

    if (ambientEnabled && !mainEl.paused) {
      ambEl.currentTime = mainEl.currentTime;
      ambEl.play().catch(() => {});
    } else {
      ambEl.pause();
    }
  }, [ambientEnabled, isDirect, isPreview]);

  useEffect(() => {
    const video = mainVideoRef.current;
    if (!isDirect || !video || isPreview) return;

    const attemptAutoplay = async () => {
      if (!wantAutoplay) return;
      try {
        await video.play();
        if (wantMuted) setShowUnmute(true);
      } catch {
        if (!video.muted) {
          video.muted = true;
          try {
            await video.play();
            setShowUnmute(true);
            return;
          } catch {
            setShowTapToPlay(true);
          }
        } else {
          setShowTapToPlay(true);
        }
      }
    };

    if (video.readyState >= 2) {
      attemptAutoplay();
    } else {
      video.addEventListener("loadedmetadata", attemptAutoplay, { once: true });
    }

    return () => {
      video.removeEventListener("loadedmetadata", attemptAutoplay);
    };
  }, [data?.url, isDirect, isPreview, wantAutoplay, wantMuted]);

  const ytSrc = useMemo(() => {
    if (!ytId) return "";
    const forceMuted = wantAutoplay && !wantMuted;
    const params = new URLSearchParams({
      rel: "0",
      playsinline: "1",
      enablejsapi: "1",
      autoplay: wantAutoplay ? "1" : "0",
      mute: wantMuted || forceMuted ? "1" : "0",
      loop: loop ? "1" : "0",
    });
    if (loop) params.set("playlist", ytId);
    if (window.location.protocol.startsWith("http")) {
      params.set("origin", window.location.origin);
    }
    return `https://www.youtube.com/embed/${ytId}?${params.toString()}`;
  }, [ytId, wantAutoplay, wantMuted, loop]);

  const handleUnmute = () => {
    if (ytId && ytIframeRef.current) {
      try {
        ytIframeRef.current.contentWindow?.postMessage(
          JSON.stringify({ event: "command", func: "unMute", args: [] }),
          "*"
        );
        ytIframeRef.current.contentWindow?.postMessage(
          JSON.stringify({ event: "command", func: "playVideo", args: [] }),
          "*"
        );
      } catch {
        // Ignore cross-frame messaging issues
      }
      setShowUnmute(false);
      return;
    }
    if (mainVideoRef.current) {
      mainVideoRef.current.muted = false;
      mainVideoRef.current.play().catch(() => {});
      setShowUnmute(false);
    }
  };

  const handleTapToPlay = () => {
    if (mainVideoRef.current) {
      mainVideoRef.current.muted = wantMuted;
      mainVideoRef.current.play().catch(() => {});
    }
    setShowTapToPlay(false);
  };

  const syncAmbientTime = () => {
    const mainEl = mainVideoRef.current;
    const ambEl = ambientVideoRef.current;
    if (!mainEl || !ambEl) return;
    if (Math.abs(ambEl.currentTime - mainEl.currentTime) > 0.35) {
      ambEl.currentTime = mainEl.currentTime;
    }
  };

  return (
    <div className="relative w-full">
      {!isPreview && hasValidUrl && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-2 sm:-inset-3 z-0 rounded-[26px] transition-opacity duration-500 ${
            ambientEnabled ? "opacity-75" : "opacity-0"
          }`}
          style={{
            transform: "scale(1.06)",
            filter: "blur(60px) saturate(185%) brightness(0.9)",
            WebkitFilter: "blur(60px) saturate(185%) brightness(0.9)",
          }}
        >
          {ytId && (
            <img
              src={`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`}
              alt=""
              className="w-full h-full object-cover rounded-3xl"
            />
          )}
          {driveId && (
            <div className="ambient-fallback w-full h-full rounded-3xl" />
          )}
          {isDirect && (
            <video
              ref={ambientVideoRef}
              src={data.url}
              muted
              playsInline
              loop={loop}
              preload="auto"
              className="w-full h-full object-cover rounded-3xl"
            />
          )}
        </div>
      )}

      <div
        className={`relative z-10 w-full aspect-video bg-black overflow-hidden flex items-center justify-center ${
          isPreview
            ? "rounded-xl border border-[#DADDE1]"
            : "rounded-2xl border border-white/10 shadow-[0_20px_60px_rgba(0,0,0,0.65)]"
        }`}
      >
        {loading && !hasValidUrl && (
          <div className="text-sm text-zinc-400 px-6 text-center">
            Loading video...
          </div>
        )}

        {!loading && errorText && !hasValidUrl && (
          <div className="text-sm text-red-300 px-6 text-center">
            {errorText}
          </div>
        )}

        {!loading && !errorText && !hasValidUrl && (
          <div className="flex flex-col items-center gap-2.5 px-6 text-center text-zinc-400">
            <div className="w-11 h-11 rounded-full bg-white/5 border border-white/10 flex items-center justify-center">
              <Video className="w-5 h-5 text-zinc-400" />
            </div>
            <p className="text-sm">No video is currently set.</p>
          </div>
        )}

        {ytId && (
          <iframe
            ref={ytIframeRef}
            key={ytSrc}
            src={ytSrc}
            title={data?.title || "Stream"}
            className="w-full h-full border-0 block bg-black"
            allow={
              wantAutoplay
                ? "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                : "accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            }
            allowFullScreen
          />
        )}

        {driveId && (
          <iframe
            key={driveId}
            src={`https://drive.google.com/file/d/${driveId}/preview`}
            title={data?.title || "Stream"}
            className="w-full h-full border-0 block bg-black"
            allow={isPreview ? "fullscreen" : "autoplay; fullscreen"}
            allowFullScreen
          />
        )}

        {isDirect && (
          <video
            ref={mainVideoRef}
            key={data.url}
            src={data.url}
            controls
            playsInline
            loop={loop}
            autoPlay={wantAutoplay}
            muted={wantAutoplay && wantMuted}
            preload={isPreview ? "metadata" : "auto"}
            className="w-full h-full block bg-black"
            onPlay={() => {
              if (!isPreview && ambientEnabled && ambientVideoRef.current) {
                syncAmbientTime();
                ambientVideoRef.current.play().catch(() => {});
              }
            }}
            onPause={() => ambientVideoRef.current?.pause()}
            onSeeking={() => {
              if (mainVideoRef.current && ambientVideoRef.current) {
                ambientVideoRef.current.currentTime =
                  mainVideoRef.current.currentTime;
              }
            }}
            onRateChange={() => {
              if (mainVideoRef.current && ambientVideoRef.current) {
                ambientVideoRef.current.playbackRate =
                  mainVideoRef.current.playbackRate;
              }
            }}
            onTimeUpdate={() => {
              if (
                !isPreview &&
                ambientEnabled &&
                mainVideoRef.current &&
                !mainVideoRef.current.paused
              ) {
                syncAmbientTime();
              }
            }}
            onVolumeChange={() => {
              if (mainVideoRef.current && !mainVideoRef.current.muted) {
                setShowUnmute(false);
              }
            }}
          />
        )}

        {showTapToPlay && (
          <button
            type="button"
            onClick={handleTapToPlay}
            className="absolute inset-0 z-20 bg-black/60 flex items-center justify-center cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 bg-[#1877F2] hover:bg-[#166FE5] text-white px-6 py-3 rounded-full font-semibold text-sm shadow-lg transition">
              <Play className="w-4 h-4 fill-current" />
              Tap to Play
            </span>
          </button>
        )}

        {showUnmute && !showTapToPlay && (
          <button
            type="button"
            onClick={handleUnmute}
            className="absolute top-3 right-3 z-20 inline-flex items-center gap-2 min-h-[38px] px-4 py-2 rounded-full border border-white/20 bg-zinc-950/80 backdrop-blur-md text-white text-xs font-semibold shadow-lg hover:bg-zinc-900 transition cursor-pointer"
          >
            <VolumeX className="w-4 h-4" />
            Tap to Unmute
          </button>
        )}
      </div>
    </div>
  );
}

function ToggleSwitch({ checked, onChange, icon: Icon, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center justify-between gap-2.5 w-full px-3 py-2.5 rounded-xl bg-[#F7F8FA] hover:bg-[#EBEDF0] border border-[#E4E6EB] text-left transition cursor-pointer"
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <span
          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition ${
            checked
              ? "bg-[#E7F3FF] text-[#1877F2]"
              : "bg-[#E4E6EB] text-[#65676B]"
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
        </span>
        <span className="text-sm font-semibold text-[#050505] truncate">
          {label}
        </span>
      </span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? "bg-[#1877F2]" : "bg-[#BCC0C4]"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </button>
  );
}

function VisitorRow({
  id,
  item,
  timeText,
  isOnline,
  onDelete,
  copiedKey,
  onCopy,
}) {
  const isGps = item?.source === "GPS";
  const lat = Number(item?.lat);
  const lng = Number(item?.lng);
  const hasCoords =
    item?.lat !== null &&
    item?.lng !== null &&
    item?.lat !== undefined &&
    item?.lng !== undefined &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);

  const coordsString = hasCoords
    ? `${lat.toFixed(5)}, ${lng.toFixed(5)}`
    : null;
  const rawId = (item?.sessionId || id || "")
    .replace(/^[vh]_/, "")
    .slice(0, 6)
    .toUpperCase();
  const DeviceIcon = isMobileDevice(item?.device) ? Smartphone : Monitor;
  const rowKey = `${isOnline ? "live" : "hist"}_${id}`;
  const isCopied = copiedKey === rowKey;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F7F8FA] hover:bg-[#F0F2F5] border border-[#E4E6EB] transition">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <div className="relative shrink-0 mt-0.5">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center ${
              isGps
                ? "bg-[#E7F6EC] text-[#1B7A34]"
                : "bg-[#E7F3FF] text-[#1877F2]"
            }`}
          >
            {isGps ? (
              <Navigation className="w-4 h-4" />
            ) : (
              <Globe className="w-4 h-4" />
            )}
          </div>
          {isOnline && (
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#31A24C] border-2 border-white" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-[#050505] break-words">
              {item?.location || "Unknown Location"}
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                isGps
                  ? "bg-[#E7F6EC] text-[#1B7A34]"
                  : "bg-[#FFF4E5] text-[#B45309]"
              }`}
            >
              {isGps ? "GPS" : "IP"}
            </span>
          </div>

          {coordsString && (
            <div className="flex items-center gap-1 text-xs text-[#1877F2] font-mono">
              <Crosshair className="w-3 h-3 shrink-0 text-[#65676B]" />
              <span className="truncate">
                {coordsString}
                {Number.isFinite(Number(item?.accuracy)) &&
                item.accuracy !== null
                  ? ` (±${Math.round(Number(item.accuracy))}m)`
                  : ""}
              </span>
              <button
                type="button"
                onClick={() => onCopy(coordsString, rowKey)}
                title="Copy coordinates"
                className="inline-flex items-center justify-center w-5 h-5 rounded text-[#65676B] hover:text-[#1877F2] hover:bg-[#E7F3FF] transition cursor-pointer shrink-0"
              >
                {isCopied ? (
                  <Check className="w-3 h-3 text-[#1B7A34]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5 flex-wrap text-xs text-[#65676B]">
            <DeviceIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{item?.device || "Unknown Device"}</span>
            <span aria-hidden="true">•</span>
            <span>#{rawId || "GUEST"}</span>
          </div>
        </div>
      </div>

      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E4E6EB] shrink-0">
        <span className="inline-flex items-center gap-1 text-xs text-[#65676B] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5" />
          {timeText}
        </span>

        <div className="flex items-center gap-1.5">
          {hasCoords && (
            <a
              href={`https://www.google.com/maps?q=${encodeURIComponent(
                lat
              )},${encodeURIComponent(lng)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#E7F3FF] text-[#1877F2] hover:bg-[#DBEAFE] transition whitespace-nowrap"
            >
              <Map className="w-3.5 h-3.5" />
              Map
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(id)}
              title="Remove record"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#E4E6EB] text-[#65676B] hover:bg-[#FEE2E2] hover:text-[#DC2626] transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ConfirmModal({
  open,
  title,
  message,
  confirmLabel,
  onCancel,
  onConfirm,
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white border border-[#DADDE1] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E4E6EB]">
          <h3 className="text-base font-bold text-[#050505]">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#65676B] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="px-5 py-4 text-sm text-[#65676B]">{message}</p>
        <div className="flex items-center justify-end gap-2 px-5 py-3 bg-[#F7F8FA] border-t border-[#E4E6EB]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-[#DC2626] hover:bg-[#B91C1C] text-white transition cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const sessionId = useRef(
    (() => {
      const existing = safeStorageGet(
        window.sessionStorage,
        STORAGE_KEYS.sessionId
      );
      if (existing) return existing;
      const created =
        "v_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      safeStorageSet(window.sessionStorage, STORAGE_KEYS.sessionId, created);
      return created;
    })()
  ).current;

  const visitId = useRef(
    "h_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7)
  ).current;

  const [routeKind, setRouteKind] = useState(() => {
    if (isAdminRoute()) return "admin";
    if (isMainRoute()) return "main";
    return "other";
  });
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [currentUser, setCurrentUser] = useState(null);
  const [adminTab, setAdminTab] = useState("visitors");

  const [ambientEnabled, setAmbientEnabled] = useState(
    () => safeStorageGet(window.localStorage, STORAGE_KEYS.ambient, "on") !== "off"
  );

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  const [videoData, setVideoData] = useState(null);
  const [videoLoading, setVideoLoading] = useState(isFirebaseConfigured);
  const [videoError, setVideoError] = useState("");
  const [videoRetry, setVideoRetry] = useState(0);
  const [titleInput, setTitleInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [optAutoplay, setOptAutoplay] = useState(true);
  const [optMuted, setOptMuted] = useState(false);
  const [optLoop, setOptLoop] = useState(true);
  const [saveBusy, setSaveBusy] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(null);
  const fileInputRef = useRef(null);

  const [presenceRaw, setPresenceRaw] = useState(null);
  const [historyRaw, setHistoryRaw] = useState(null);
  const [presenceError, setPresenceError] = useState("");
  const [historyError, setHistoryError] = useState("");

  // Explicit opt-in consent state for main-page visitors: "prompt" | "ip" | "gps" | "off"
  const [consentChoice, setConsentChoice] = useState(() =>
    safeStorageGet(window.sessionStorage, STORAGE_KEYS.consent, "prompt")
  );
  const [shareMode, setShareMode] = useState("off");
  const [locBusy, setLocBusy] = useState(false);
  const latestLocationRef = useRef(null);
  const gpsWatchRef = useRef(null);

  const [nowTick, setNowTick] = useState(Date.now());
  const [confirmState, setConfirmState] = useState(null);
  const [toast, setToast] = useState(null);
  const [copiedKey, setCopiedKey] = useState("");
  const toastTimerRef = useRef(null);

  const notify = useCallback((message, type = "success") => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const syncRoute = useCallback(() => {
    if (isAdminRoute()) {
      setRouteKind("admin");
      document.title = "Admin — Stream";
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", "#1877F2");
    } else if (isMainRoute()) {
      setRouteKind("main");
      document.title = "Stream";
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", "#070709");
    } else {
      setRouteKind("other");
      document.title = "Stream";
    }
  }, []);

  const navigateTo = useCallback(
    (target) => {
      if (window.location.protocol === "file:") {
        window.location.hash = target === "/admin" ? "#/admin" : "";
      } else {
        window.history.pushState({}, "", target);
      }
      syncRoute();
    },
    [syncRoute]
  );

  useEffect(() => {
    syncRoute();
    window.addEventListener("popstate", syncRoute);
    window.addEventListener("hashchange", syncRoute);
    return () => {
      window.removeEventListener("popstate", syncRoute);
      window.removeEventListener("hashchange", syncRoute);
    };
  }, [syncRoute]);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (gpsWatchRef.current !== null && "geolocation" in navigator) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) return;
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (user && db) {
        remove(ref(db, `presence/${sessionId}`)).catch(() => {});
        remove(ref(db, `locationHistory/${visitId}`)).catch(() => {});
      }
    });
    return () => unsub();
  }, [sessionId, visitId]);

  useEffect(() => {
    if (!isFirebaseConfigured || !db) return;
    setVideoLoading(true);
    setVideoError("");
    const unsub = onValue(
      ref(db, "settings/video"),
      (snap) => {
        const data = snap.val();
        setVideoData(data);
        setVideoLoading(false);
        setVideoError("");
        if (data) {
          setTitleInput(data.title || "");
          setUrlInput(data.url || "");
          setOptAutoplay(data.autoplay ?? true);
          setOptMuted(data.muted ?? false);
          setOptLoop(data.loop ?? true);
        }
      },
      (err) => {
        setVideoLoading(false);
        setVideoData(null);
        setVideoError(`Unable to load shared video (${err.code}).`);
      }
    );
    return () => unsub();
  }, [videoRetry]);

  const stopGpsWatch = useCallback(() => {
    if (gpsWatchRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    }
  }, []);

  const writeMainScreenLocation = useCallback(
    async (locData) => {
      if (!isFirebaseConfigured || !db) return;
      if (!isMainRoute() || currentUser) return;

      latestLocationRef.current = locData;
      const payload = {
        sessionId,
        page: "/",
        source: locData.source,
        location: locData.location,
        lat: locData.lat,
        lng: locData.lng,
        accuracy: locData.accuracy,
        timezone:
          locData.timezone ||
          Intl.DateTimeFormat().resolvedOptions().timeZone ||
          "",
        device: detectDevice(),
        joinedAt: Date.now(),
      };

      const myPresenceRef = ref(db, `presence/${sessionId}`);
      const myHistoryRef = ref(db, `locationHistory/${visitId}`);

      try {
        await onDisconnect(myPresenceRef).remove();
        await set(myPresenceRef, payload);
        setShareMode(locData.source === "GPS" ? "gps" : "ip");
      } catch {
        // Blocked by RTDB rules
      }

      try {
        await set(myHistoryRef, payload);
      } catch {
        // Blocked by RTDB rules
      }
    },
    [currentUser, sessionId, visitId]
  );

  // Sync presence strictly on exact "/" route and only after the visitor opts in
  useEffect(() => {
    if (!isFirebaseConfigured || !db || !authReady) return;
    const optedIn = consentChoice === "ip" || consentChoice === "gps";
    const shouldSync = routeKind === "main" && !currentUser && optedIn;

    if (!shouldSync) {
      stopGpsWatch();
      setShareMode("off");
      remove(ref(db, `presence/${sessionId}`)).catch(() => {});
      return;
    }

    let cancelled = false;
    const unsub = onValue(ref(db, ".info/connected"), async (snap) => {
      if (snap.val() !== true || cancelled || !isMainRoute()) return;
      if (latestLocationRef.current) {
        await writeMainScreenLocation(latestLocationRef.current);
      } else if (consentChoice === "ip") {
        const ipLoc = await fetchApproxIpLocation();
        if (!cancelled) await writeMainScreenLocation(ipLoc);
      }
    });

    const handleVisibility = () => {
      if (
        isMainRoute() &&
        document.visibilityState === "visible" &&
        latestLocationRef.current
      ) {
        writeMainScreenLocation(latestLocationRef.current);
      }
    };

    const handlePageHide = () => {
      if (isMainRoute()) {
        remove(ref(db, `presence/${sessionId}`)).catch(() => {});
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      cancelled = true;
      unsub();
      stopGpsWatch();
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      remove(ref(db, `presence/${sessionId}`)).catch(() => {});
    };
  }, [
    authReady,
    routeKind,
    currentUser,
    consentChoice,
    sessionId,
    stopGpsWatch,
    writeMainScreenLocation,
  ]);

  const handleShareApprox = async () => {
    setLocBusy(true);
    setConsentChoice("ip");
    safeStorageSet(window.sessionStorage, STORAGE_KEYS.consent, "ip");
    const ipLoc = await fetchApproxIpLocation();
    await writeMainScreenLocation(ipLoc);
    setLocBusy(false);
  };

  const handleShareGps = () => {
    if (!("geolocation" in navigator)) {
      notify("Geolocation is unavailable in this browser.", "error");
      return;
    }
    setLocBusy(true);
    const handlePos = async (pos) => {
      if (!isMainRoute() || currentUser) return;
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const accuracy = Math.round(pos.coords.accuracy);
      const address = await reverseGeocode(lat, lng);
      setConsentChoice("gps");
      safeStorageSet(window.sessionStorage, STORAGE_KEYS.consent, "gps");
      await writeMainScreenLocation({
        source: "GPS",
        location: address,
        lat,
        lng,
        accuracy,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      });
      setLocBusy(false);
    };

    navigator.geolocation.getCurrentPosition(
      handlePos,
      () => {
        setLocBusy(false);
        notify("Location permission declined.", "error");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );

    if (gpsWatchRef.current === null) {
      gpsWatchRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          const prev = latestLocationRef.current;
          if (!prev || prev.source !== "GPS") return;
          const dLat = Math.abs(pos.coords.latitude - (prev.lat || 0));
          const dLng = Math.abs(pos.coords.longitude - (prev.lng || 0));
          if (
            dLat > 0.0003 ||
            dLng > 0.0003 ||
            (prev.accuracy && pos.coords.accuracy < prev.accuracy - 15)
          ) {
            handlePos(pos);
          }
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }
      );
    }
  };

  const handleStopLocation = () => {
    stopGpsWatch();
    latestLocationRef.current = null;
    setShareMode("off");
    setConsentChoice("off");
    safeStorageSet(window.sessionStorage, STORAGE_KEYS.consent, "off");
    if (db) {
      remove(ref(db, `presence/${sessionId}`)).catch(() => {});
      remove(ref(db, `locationHistory/${visitId}`)).catch(() => {});
    }
  };

  // Admin live listeners
  useEffect(() => {
    if (!isFirebaseConfigured || !db || !currentUser || routeKind !== "admin") {
      setPresenceRaw(null);
      setHistoryRaw(null);
      return;
    }

    const unsubPresence = onValue(
      ref(db, "presence"),
      (snap) => {
        setPresenceRaw(snap.val());
        setPresenceError("");
      },
      (err) => setPresenceError(`Cannot read active visitors (${err.code}).`)
    );

    const unsubHistory = onValue(
      ref(db, "locationHistory"),
      (snap) => {
        setHistoryRaw(snap.val());
        setHistoryError("");
      },
      (err) => setHistoryError(`Cannot read visit history (${err.code}).`)
    );

    return () => {
      unsubPresence();
      unsubHistory();
    };
  }, [currentUser, routeKind]);

  const handleToggleAmbient = () => {
    setAmbientEnabled((prev) => {
      const next = !prev;
      safeStorageSet(window.localStorage, STORAGE_KEYS.ambient, next ? "on" : "off");
      return next;
    });
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!auth) return;
    setLoginError("");
    setLoginBusy(true);
    try {
      await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPassword);
      setLoginEmail("");
      setLoginPassword("");
    } catch (err) {
      const messages = {
        "auth/invalid-credential": "Incorrect email or password.",
        "auth/user-not-found": "No account found for that email.",
        "auth/wrong-password": "Incorrect password.",
        "auth/too-many-requests": "Too many attempts. Try again later.",
      };
      setLoginError(messages[err.code] || err.message);
    } finally {
      setLoginBusy(false);
    }
  };

  const saveVideoConfig = async (url) => {
    if (!db) return;
    if (!isSafeHttpUrl(url)) {
      notify("Enter a valid http(s) URL.", "error");
      return;
    }
    setSaveBusy(true);
    try {
      await set(ref(db, "settings/video"), {
        title: titleInput.trim(),
        url: url.trim(),
        autoplay: optAutoplay,
        muted: optMuted,
        loop: optLoop,
        updatedAt: Date.now(),
      });
      notify("Shared video published to Firebase.");
    } catch (err) {
      notify(`Save failed: ${err.message}`, "error");
    } finally {
      setSaveBusy(false);
    }
  };

  const handleSaveVideo = (e) => {
    e.preventDefault();
    saveVideoConfig(urlInput.trim());
  };

  const handleClearVideo = async () => {
    if (!db) return;
    setConfirmState(null);
    try {
      await set(ref(db, "settings/video"), null);
      setTitleInput("");
      setUrlInput("");
      notify("Video cleared.");
    } catch (err) {
      notify(`Clear failed: ${err.message}`, "error");
    }
  };

  const handleUploadFile = () => {
    if (!storage || !selectedFile) return;
    setUploadProgress(0);
    const fileRef = storageRef(
      storage,
      `videos/${Date.now()}_${selectedFile.name}`
    );
    const task = uploadBytesResumable(fileRef, selectedFile);

    task.on(
      "state_changed",
      (snap) => {
        setUploadProgress(
          Math.round((snap.bytesTransferred / snap.totalBytes) * 100)
        );
      },
      (err) => {
        setUploadProgress(null);
        notify(`Upload failed: ${err.message}`, "error");
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          setUrlInput(downloadUrl);
          await saveVideoConfig(downloadUrl);
          setSelectedFile(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
        } finally {
          setUploadProgress(null);
        }
      }
    );
  };

  const handleDeleteHistoryItem = async (id) => {
    if (!db) return;
    try {
      await remove(ref(db, `locationHistory/${id}`));
    } catch (err) {
      notify(`Delete failed: ${err.message}`, "error");
    }
  };

  const handleClearHistory = async () => {
    if (!db) return;
    setConfirmState(null);
    try {
      await remove(ref(db, "locationHistory"));
      notify("Visit history cleared.");
    } catch (err) {
      notify(`Failed to clear history: ${err.message}`, "error");
    }
  };

  const handleCopyCoords = async (text, key) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      notify("Coordinates copied.");
      setTimeout(() => setCopiedKey((c) => (c === key ? "" : c)), 1600);
    }
  };

  const activeEntries = useMemo(() => {
    if (!presenceRaw) return [];
    return Object.entries(presenceRaw)
      .filter(([, item]) => isMainScreenRecord(item))
      .sort((a, b) => (b[1]?.joinedAt || 0) - (a[1]?.joinedAt || 0));
  }, [presenceRaw]);

  const historyEntries = useMemo(() => {
    if (!historyRaw) return [];
    return Object.entries(historyRaw)
      .filter(([, item]) => isMainScreenRecord(item))
      .sort((a, b) => (b[1]?.joinedAt || 0) - (a[1]?.joinedAt || 0));
  }, [historyRaw]);

  const detectedSource = detectSourceType(urlInput.trim());
  const adminInitial = (currentUser?.email?.[0] || "A").toUpperCase();

  if (!isFirebaseConfigured) {
    return (
      <div className="min-h-screen bg-[#070709] text-zinc-300 flex items-center justify-center p-6 text-sm text-center">
        Service configuration is incomplete.
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans antialiased">
      {/* ================= MAIN PAGE (/) — NO ADMIN REFERENCES ================= */}
      {routeKind !== "admin" && (
        <main className="min-h-[100dvh] bg-[#070709] text-zinc-100 flex flex-col items-center justify-center px-4 py-6 relative overflow-x-hidden">
          <div className="w-full max-w-[1040px] flex flex-col gap-3 relative z-10">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              {videoData?.title ? (
                <h1 className="text-lg font-semibold tracking-tight text-white truncate">
                  {videoData.title}
                </h1>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2 ml-auto">
                {routeKind === "main" && authReady && !currentUser && <ViewerPhotoReview />}
                {routeKind === "main" && !currentUser && shareMode !== "off" && (
                  <button
                    type="button"
                    onClick={handleStopLocation}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full text-xs font-medium border bg-zinc-900/80 border-zinc-700 text-zinc-200 hover:text-white transition cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    Stop Sharing
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleAmbient}
                  aria-pressed={ambientEnabled}
                  className={`inline-flex items-center gap-2 min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-medium border backdrop-blur-md transition cursor-pointer ${
                    ambientEnabled
                      ? "bg-zinc-900/85 border-[#1877F2]/60 text-white"
                      : "bg-zinc-900/75 border-zinc-800 text-zinc-400 hover:text-white"
                  }`}
                >
                  <Sparkles
                    className={`w-3.5 h-3.5 ${
                      ambientEnabled ? "text-[#60A5FA]" : "text-zinc-500"
                    }`}
                  />
                  Ambient Mode
                </button>
              </div>
            </div>

            <VideoPlayer
              data={videoData}
              loading={videoLoading}
              errorText={videoError}
              isPreview={false}
              ambientEnabled={ambientEnabled}
            />
            {videoError && <button type="button" onClick={() => setVideoRetry(n => n + 1)} className="self-center rounded-lg border border-zinc-700 px-4 py-2 text-sm">Retry loading video</button>}



            {routeKind === "main" &&
              authReady &&
              !currentUser &&
              consentChoice === "prompt" && (
                <div className="mt-1 flex items-center justify-between gap-3 flex-wrap rounded-xl bg-zinc-900/90 border border-zinc-800 px-4 py-2.5 text-xs text-zinc-300">
                  <span className="inline-flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
                    Optional: share your location with this stream&apos;s visitor list.
                  </span>
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      disabled={locBusy}
                      onClick={handleShareGps}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white font-semibold disabled:opacity-50 transition cursor-pointer"
                    >
                      <Navigation className="w-3 h-3" />
                      {locBusy ? "Checking..." : "Exact GPS"}
                    </button>
                    <button
                      type="button"
                      disabled={locBusy}
                      onClick={handleShareApprox}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-medium disabled:opacity-50 transition cursor-pointer"
                    >
                      <Globe className="w-3 h-3" />
                      Approx City
                    </button>
                    <button
                      type="button"
                      onClick={handleStopLocation}
                      aria-label="Decline location sharing"
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white transition cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
          </div>
        </main>
      )}

      {/* ================= MINIMAL ADMIN LOGIN (FB WHITE & BLUE) ================= */}
      {routeKind === "admin" && !currentUser && (
        <section className="min-h-[100dvh] bg-[#F0F2F5] text-[#050505] flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-[#DADDE1] shadow-[0_8px_28px_rgba(0,0,0,0.08)] p-6">
            <div className="flex items-center justify-center gap-2.5 mb-6">
              <div className="w-10 h-10 rounded-full bg-[#1877F2] text-white flex items-center justify-center shadow-sm">
                <Tv className="w-5 h-5" />
              </div>
              <span className="text-2xl font-extrabold tracking-tight text-[#1877F2]">
                stream
              </span>
            </div>

            <form onSubmit={handleLogin} className="space-y-3">
              <div className="relative">
                <Mail className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#DADDE1] bg-[#F5F6F7] focus:bg-white focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 outline-none text-[16px] transition"
                />
              </div>

              <div className="relative">
                <Lock className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full h-11 pl-10 pr-10 rounded-lg border border-[#DADDE1] bg-[#F5F6F7] focus:bg-white focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 outline-none text-[16px] transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full hover:bg-[#E4E6EB] text-[#65676B] flex items-center justify-center cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>

              {loginError && (
                <div className="flex items-center gap-2 rounded-lg bg-[#FEE2E2] text-[#B91C1C] px-3 py-2 text-xs font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                disabled={loginBusy}
                className="w-full h-11 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold text-[15px] inline-flex items-center justify-center gap-2 disabled:opacity-55 transition cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                {loginBusy ? "Signing in..." : "Log In"}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* ================= MINIMAL ADMIN DASHBOARD (FB WHITE & BLUE) ================= */}
      {routeKind === "admin" && currentUser && (
        <section className="min-h-[100dvh] bg-[#F0F2F5] text-[#050505] flex flex-col">
          <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#DADDE1] shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
            <div className="max-w-4xl mx-auto h-full px-3 sm:px-4 grid grid-cols-12 items-center gap-2">
              <div className="col-span-4 flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center shrink-0">
                  <Tv className="w-[18px] h-[18px]" />
                </div>
                <span className="hidden sm:inline text-lg font-extrabold tracking-tight text-[#1877F2]">
                  stream
                </span>
              </div>

              <nav
                aria-label="Admin sections"
                className="col-span-4 h-full flex items-center justify-center gap-1"
              >
                {[
                  {
                    id: "visitors",
                    label: "Visitors",
                    icon: MapPin,
                    badge: activeEntries.length,
                  },
                  { id: "video", label: "Video", icon: Video },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = adminTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAdminTab(tab.id)}
                      title={tab.label}
                      className={`relative flex-1 max-w-[132px] h-full flex items-center justify-center px-2 text-sm font-semibold transition cursor-pointer ${
                        active
                          ? "text-[#1877F2]"
                          : "text-[#65676B] hover:text-[#050505]"
                      }`}
                    >
                      <span
                        className={`flex items-center justify-center gap-1.5 w-full h-10 rounded-lg transition ${
                          active ? "" : "hover:bg-[#F2F2F2]"
                        }`}
                      >
                        <Icon className="w-5 h-5 shrink-0" />
                        <span className="hidden md:inline">{tab.label}</span>
                        {typeof tab.badge === "number" && tab.badge > 0 && (
                          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-[#31A24C] text-white">
                            {tab.badge}
                          </span>
                        )}
                      </span>
                      {active && (
                        <span className="absolute bottom-0 left-1 right-1 h-[3px] rounded-t-full bg-[#1877F2]" />
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="col-span-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => navigateTo("/")}
                  title="Open Main Page"
                  className="h-9 px-2.5 sm:px-3 rounded-full bg-[#E7F3FF] hover:bg-[#DBEAFE] text-[#1877F2] font-semibold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Main</span>
                </button>
                <div
                  title={currentUser.email}
                  className="hidden sm:flex w-9 h-9 rounded-full bg-[#1877F2] text-white text-sm font-bold items-center justify-center shrink-0 select-none"
                >
                  {adminInitial}
                </div>
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="w-9 h-9 rounded-full bg-[#E4E6EB] hover:bg-[#FEE2E2] text-[#050505] hover:text-[#DC2626] inline-flex items-center justify-center transition cursor-pointer shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </header>

          <div className="w-full max-w-3xl mx-auto px-3 sm:px-4 py-5 space-y-4 flex-1">
            {adminTab === "visitors" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#E7F6EC] text-[#1B7A34] flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-2xl font-bold leading-none">
                        {activeEntries.length}
                      </div>
                      <div className="text-xs text-[#65676B] mt-1">
                        Online on /
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                      <History className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-2xl font-bold leading-none">
                        {historyEntries.length}
                      </div>
                      <div className="text-xs text-[#65676B] mt-1">
                        Saved Visits
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4">
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#E4E6EB]">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-full bg-[#E7F6EC] text-[#1B7A34] flex items-center justify-center">
                        <MapPin className="w-4 h-4" />
                      </span>
                      <h2 className="text-[15px] font-bold">Active Visitors</h2>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#E7F6EC] text-[#1B7A34]">
                      <span className="w-2 h-2 rounded-full bg-[#31A24C]" />
                      {presenceError ? "Rule needed" : `${activeEntries.length} Online`}
                    </span>
                  </div>

                  {presenceError ? (
                    <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                      {presenceError}
                    </div>
                  ) : activeEntries.length === 0 ? (
                    <div className="py-7 text-center text-sm text-[#65676B] bg-[#F7F8FA] rounded-xl border border-dashed border-[#CED0D4]">
                      No active visitors on the main screen.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[300px] overflow-y-auto">
                      {activeEntries.map(([id, member]) => (
                        <VisitorRow
                          key={id}
                          id={id}
                          item={member}
                          isOnline
                          timeText={formatElapsed(member?.joinedAt, nowTick)}
                          copiedKey={copiedKey}
                          onCopy={handleCopyCoords}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <LocalGpsTest />
                <AdminPhotoReview />

                <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4">
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#E4E6EB]">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center">
                        <History className="w-4 h-4" />
                      </span>
                      <h2 className="text-[15px] font-bold">Visit History</h2>
                    </div>
                    <button
                      type="button"
                      disabled={!historyRaw || Object.keys(historyRaw).length === 0}
                      onClick={() =>
                        setConfirmState({
                          title: "Clear history?",
                          message: "Delete all saved location history records.",
                          confirmLabel: "Clear",
                          action: handleClearHistory,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#FEE2E2] hover:bg-[#FECACA] text-[#DC2626] disabled:opacity-40 cursor-pointer transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear
                    </button>
                  </div>

                  {historyError ? (
                    <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                      {historyError}
                    </div>
                  ) : historyEntries.length === 0 ? (
                    <div className="py-7 text-center text-sm text-[#65676B] bg-[#F7F8FA] rounded-xl border border-dashed border-[#CED0D4]">
                      No saved visits yet.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[340px] overflow-y-auto">
                      {historyEntries.map(([id, record]) => (
                        <VisitorRow
                          key={id}
                          id={id}
                          item={record}
                          isOnline={false}
                          timeText={formatDateTime(record?.joinedAt)}
                          onDelete={handleDeleteHistoryItem}
                          copiedKey={copiedKey}
                          onCopy={handleCopyCoords}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {adminTab === "video" && (
              <>
                <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4E6EB]">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center">
                        <Video className="w-4 h-4" />
                      </span>
                      <h2 className="text-[15px] font-bold">Video</h2>
                    </div>
                    {detectedSource && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-[#E7F3FF] text-[#1877F2]">
                        <CheckCircle2 className="w-3 h-3" />
                        {detectedSource}
                      </span>
                    )}
                  </div>

                  <form onSubmit={handleSaveVideo} className="space-y-3">
                    <div className="relative">
                      <Type className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={titleInput}
                        onChange={(e) => setTitleInput(e.target.value)}
                        placeholder="Title (optional)"
                        className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#DADDE1] bg-[#F5F6F7] focus:bg-white focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 outline-none text-[16px] transition"
                      />
                    </div>

                    <div className="relative">
                      <Link2 className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="url"
                        required
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        placeholder="MP4, WebM, YouTube, or Google Drive URL"
                        className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#DADDE1] bg-[#F5F6F7] focus:bg-white focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 outline-none text-[16px] transition"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <ToggleSwitch
                        checked={optAutoplay}
                        onChange={setOptAutoplay}
                        icon={Play}
                        label="Autoplay"
                      />
                      <ToggleSwitch
                        checked={optMuted}
                        onChange={setOptMuted}
                        icon={VolumeX}
                        label="Muted"
                      />
                      <ToggleSwitch
                        checked={optLoop}
                        onChange={setOptLoop}
                        icon={Repeat}
                        label="Loop"
                      />
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={saveBusy}
                        className="flex-1 h-10 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-55 transition cursor-pointer"
                      >
                        <Radio className="w-4 h-4" />
                        {saveBusy ? "Saving..." : "Set Live"}
                      </button>
                      <button
                        type="button"
                        disabled={!videoData?.url}
                        onClick={() =>
                          setConfirmState({
                            title: "Clear video?",
                            message: "Remove the current video from the main screen.",
                            confirmLabel: "Clear",
                            action: handleClearVideo,
                          })
                        }
                        className="h-10 px-4 rounded-lg bg-[#FEE2E2] hover:bg-[#FECACA] text-[#DC2626] font-semibold text-sm inline-flex items-center gap-1.5 disabled:opacity-40 transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        Clear
                      </button>
                    </div>
                  </form>

                  <div className="pt-3 border-t border-[#E4E6EB] flex flex-col sm:flex-row gap-2">
                    <label className="flex-1 flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-dashed border-[#BDD7FC] bg-[#F5F9FF] hover:bg-[#E7F3FF]/70 transition cursor-pointer min-w-0">
                      <FileVideo className="w-4 h-4 text-[#1877F2] shrink-0" />
                      <span className="text-sm font-medium text-[#050505] truncate">
                        {selectedFile
                          ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                          : "Upload video file..."}
                      </span>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="video/*"
                        className="hidden"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!selectedFile || uploadProgress !== null}
                      onClick={handleUploadFile}
                      className="h-10 px-4 rounded-lg bg-[#E7F3FF] hover:bg-[#DBEAFE] text-[#1877F2] font-semibold text-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-45 transition cursor-pointer shrink-0"
                    >
                      <Upload className="w-4 h-4" />
                      {uploadProgress !== null ? `${uploadProgress}%` : "Upload"}
                    </button>
                  </div>

                  {uploadProgress !== null && (
                    <div className="h-1.5 w-full rounded-full bg-[#E4E6EB] overflow-hidden">
                      <div
                        className="h-full bg-[#1877F2] transition-all duration-200"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  )}
                </div>

                <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-4">
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#E4E6EB]">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center">
                        <Eye className="w-4 h-4" />
                      </span>
                      <h2 className="text-[15px] font-bold">Preview</h2>
                    </div>
                    <span className="text-xs text-[#65676B]">Paused</span>
                  </div>
                  <VideoPlayer data={videoData} loading={videoLoading} errorText={videoError} isPreview />
                  {videoError && <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">Check that Realtime Database rules permit public reads at settings/video, that the admin UID is correct, and that Vercel points to the same Firebase database. <button type="button" className="underline" onClick={() => setVideoRetry(n => n + 1)}>Retry</button></div>}
                  <p className="mt-2 text-xs text-zinc-500">Published video selection updates for all viewers. Playback position is independent on each device.</p>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title || ""}
        message={confirmState?.message || ""}
        confirmLabel={confirmState?.confirmLabel || "Confirm"}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => confirmState?.action?.()}
      />

      {toast && (
        <div className="fixed bottom-4 right-4 z-50">
          <div
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-lg border text-sm font-medium ${
              toast.type === "error"
                ? "bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]"
                : "bg-[#050505] border-white/10 text-white"
            }`}
          >
            {toast.type === "error" ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#31A24C]" />
            )}
            <span className="text-xs sm:text-sm">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss"
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
