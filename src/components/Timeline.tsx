import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { Camera, Heart, Music2, Pause, Play, Plus, RotateCcw, Smile, X, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RelationshipPets } from "@/components/RelationshipPets";
import {
  memories as baseMemories,
  sortMemories,
  formatDate,
  type Memory,
} from "@/data/memories";
import { uploadImageToCloudinary } from "@/lib/cloudinary";
import {
  insertMemory,
  fetchMemories,
  deleteMemory,
  subscribeToNewMemories,
  fetchSpecialDates,
  insertSpecialDate,
  deleteSpecialDate,
  subscribeToSpecialDates,
  fetchReactions,
  addReaction,
  deleteReactions,
  deleteSingleReaction,
  subscribeToReactions,
  fetchBucketList,
  insertBucketItem,
  toggleBucketItem,
  deleteBucketItem,
  subscribeToBucketList,
  fetchRecipes,
  insertRecipe,
  deleteRecipe as deleteRecipeSupabase,
  subscribeToRecipes,
  fetchWatchlist,
  insertWatchItem,
  updateWatchItem,
  deleteWatchItem,
  subscribeToWatchlist,
  type MemoryRow,
  type SpecialDateRow,
  type ReactionRecord,
} from "@/lib/supabase";

// ── Spotify (Web Playback SDK) ──
const SPOTIFY_CLIENT_ID = "90c592f4b2024fd8b07413b63a277bfb";
const SPOTIFY_SCOPES = "streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing";
const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token";
const SPOTIFY_SDK_URL = "https://sdk.scdn.co/spotify-player.js";
const SPOTIFY_REDIRECT_URI = "com.miguel.loveletter://callback";
const CalendarReminderSync = registerPlugin<{ syncNow: () => Promise<void> }>(
  "CalendarReminderSync",
);

function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  window.crypto.getRandomValues(array);
  return base64UrlEncode(array);
}

async function generateCodeChallenge(codeVerifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(codeVerifier);
  const digest = await window.crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

function base64UrlEncode(buffer: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < buffer.length; i++) {
    binary += String.fromCharCode(buffer[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function getSpotifyAuthUrl(redirectUri: string, codeChallenge: string): string {

  const params = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: SPOTIFY_SCOPES,
    code_challenge_method: "S256",
    code_challenge: codeChallenge,
    show_dialog: "true",
  });
  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

async function exchangeCodeForToken(
  code: string,
  codeVerifier: string,
  redirectUri: string
): Promise<string | null> {
  const response = await fetch(SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: SPOTIFY_CLIENT_ID,
      code_verifier: codeVerifier,
    }),
  });

  if (!response.ok) return null;
  const data = await response.json();
  return data.access_token ?? null;
}

function getSpotifyCodeFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  return params.get("code") ?? null;
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady: () => void;
    Spotify: any;
  }
}

function toMemory(row: MemoryRow): Memory {
  return {
    id: row.id,
    title: row.title,
    date: row.date,
    description: row.description,
    ...(row.image_url ? { image: row.image_url } : {}),
    ...(row.music_url ? { music_url: row.music_url } : {}),
  };
}

function Photo({ src, alt }: { src?: string | undefined; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken)
    return (
      <div className="photo-slot">
        <Camera />
        <span>tu foto aquí</span>
      </div>
    );
  return <img src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} />;
}

function extractSpotifyTrackId(url: string): string | null {
  const match =
    url.match(/track\/([a-zA-Z0-9]+)/) ||
    url.match(/spotify:track:([a-zA-Z0-9]+)/);
  return match ? (match[1] ?? null) : null;
}

function trackUriFromMemory(musicUrl: string | undefined | null): string | null {
  if (!musicUrl) return null;
  const trackId = extractSpotifyTrackId(musicUrl);
  return trackId ? `spotify:track:${trackId}` : null;
}

async function fetchSpotifyTrackInfo(musicUrl: string): Promise<{ title: string; artist: string } | null> {
  try {
    const trackId = extractSpotifyTrackId(musicUrl);
    if (!trackId) return null;
    const response = await fetch(`https://open.spotify.com/oembed?url=https://open.spotify.com/track/${trackId}`);
    if (!response.ok) return null;
    const data = await response.json();
    // oEmbed title is usually "Song Name - Artist Name", author_name is the artist
    const title = data.title || "";
    const artist = data.author_name || "";
    return { title, artist };
  } catch {
    return null;
  }
}

function MusicPlayButton({
  trackId,
  trackUri,
  trackInfo,
  isPlaying,
  onTogglePlay,
}: {
  trackId: string | null;
  trackUri: string | null;
  trackInfo: { title: string; artist: string } | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
}) {
  const [showEmbed, setShowEmbed] = useState(false);

  const handleToggle = () => {
    onTogglePlay();
    setShowEmbed((prev) => !prev);
  };

  return (
    <div className="memory-music-container">
      <div className="memory-song-row">
        <span className="memory-song-info">
          <span className="memory-song-note">♪</span>
          {trackInfo ? `${trackInfo.artist} – ${trackInfo.title}` : "Spotify"}
        </span>
        <Button
          variant="ghost"
          className="memory-music"
          aria-label={isPlaying || showEmbed ? "Pausar música" : "Escuchar música"}
          onClick={handleToggle}
          disabled={!trackUri && !trackId}
        >
          {isPlaying || showEmbed ? <Pause size={14} /> : <Play size={14} />}
          <span className="ml-1 text-[10px]">{showEmbed ? "Ocultar" : "Escuchar"}</span>
        </Button>
      </div>

      {showEmbed && trackId && (
        <div className="memory-embed-wrapper mt-2 overflow-hidden rounded-xl">
          <iframe
            src={`https://open.spotify.com/embed/track/${trackId}?utm_source=generator&theme=0`}
            width="100%"
            height="80"
            frameBorder="0"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            style={{ borderRadius: "12px", border: "none" }}
          />
          <div className="flex justify-end mt-1 px-1">
            <a
              href={`https://open.spotify.com/track/${trackId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
            >
              Abrir en App Spotify ↗
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

function PullToRefreshIndicator({ refreshing, pullDistance }: { refreshing: boolean; pullDistance: number }) {
  if (pullDistance <= 5 && !refreshing) return null;

  return (
    <div
      className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center bg-pink-100/95 dark:bg-pink-950/95 backdrop-blur-md text-pink-700 dark:text-pink-300 text-xs font-serif font-bold shadow-md transition-all duration-150 py-2.5"
      style={{
        transform: `translateY(${Math.min(pullDistance, 70)}px)`,
        opacity: Math.min(pullDistance / 40, 1),
      }}
    >
      <div className="flex items-center gap-2">
        <span className={`inline-block ${refreshing ? "animate-spin" : ""}`}>♡</span>
        <span>{refreshing ? "Actualizando nuestros recuerdos..." : "Suelta para actualizar ♡"}</span>
      </div>
    </div>
  );
}

const EMOJI_OPTIONS = ["❤️", "🥰", "😂", "🔥", "🥹", "✨"];

function ReactionPicker({
  targetId,
  onReact,
  onRemoveReaction,
  hasReactions,
}: {
  targetId: string;
  onReact: (targetId: string, emoji: string) => void;
  onRemoveReaction?: (targetId: string) => void;
  hasReactions?: boolean;
}) {
  const [open, setOpen] = useState(false);

  // When reactions exist, 😊 button is on the right side -> align popover to right-0 so it opens extending left!
  // When no reactions exist, 😊 button is on the left side -> align popover to left-0 so it opens extending right!
  const positionClass = hasReactions ? "right-0" : "left-0";

  return (
    <div className="relative inline-block shrink-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="text-xs text-muted-foreground hover:text-pink-600 p-2 rounded-full hover:bg-pink-100/60 transition-colors flex items-center gap-1"
        aria-label="Reaccionar con emoji"
      >
        <Smile size={18} />
      </button>

      {open && (
        <div className={`absolute bottom-full mb-1.5 ${positionClass} z-50 bg-white/95 dark:bg-card/95 backdrop-blur border border-pink-200/90 rounded-full p-1 px-2 shadow-xl flex items-center gap-1 animate-in zoom-in-95 duration-150 max-w-[250px] overflow-x-auto whitespace-nowrap`}>
          {EMOJI_OPTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onReact(targetId, emoji);
                setOpen(false);
              }}
              className="text-xl sm:text-2xl p-1 hover:scale-125 transition-transform active:scale-95 shrink-0"
            >
              {emoji}
            </button>
          ))}
          {hasReactions && onRemoveReaction && (
            <button
              type="button"
              onClick={() => {
                onRemoveReaction(targetId);
                setOpen(false);
              }}
              className="text-xs text-pink-400 hover:text-pink-600 p-1 hover:scale-110 transition-transform shrink-0 ml-0.5 border-l border-pink-200/60 pl-1 font-bold"
              aria-label="Quitar reacción"
              title="Quitar todas las reacciones"
            >
              ✕
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ReactionPills({
  reactions,
  onReact,
  onRemoveEmoji,
  targetId,
}: {
  reactions: Record<string, number> | undefined;
  onReact: (targetId: string, emoji: string) => void;
  onRemoveEmoji?: (targetId: string, emoji: string) => void;
  targetId: string;
}) {
  if (!reactions || Object.keys(reactions).length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1 my-1">
      {Object.entries(reactions).map(([emoji, count]) => {
        if (count <= 0) return null;
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => {
              if (onRemoveEmoji) {
                onRemoveEmoji(targetId, emoji);
              } else {
                onReact(targetId, emoji);
              }
            }}
            className="text-xs bg-pink-100/90 dark:bg-pink-950/90 border border-pink-200/80 rounded-full px-2 py-0.5 text-pink-700 dark:text-pink-300 font-bold hover:scale-105 transition-all flex items-center gap-1 shadow-2xs group relative"
            title="Toca para quitar reacción"
          >
            <span>{emoji}</span>
            <span className="text-[10px] font-extrabold">{count}</span>
            <span className="text-[9px] text-pink-400 group-hover:inline hidden ml-0.5">✕</span>
          </button>
        );
      })}
    </div>
  );
}

function MemoryCard({
  memory,
  side,
  onDelete,
  onPlayMusic,
  trackInfo,
  isPlaying,
  reactions,
  onReact,
  onRemoveReaction,
  onRemoveEmoji,
}: {
  memory: Memory;
  side: "left" | "right";
  onDelete?: (() => void) | undefined;
  onPlayMusic?: ((trackUri: string | null, musicUrl?: string) => void) | undefined;
  trackInfo?: { title: string; artist: string } | null;
  isPlaying?: boolean;
  reactions?: Record<string, number>;
  onReact?: (targetId: string, emoji: string) => void;
  onRemoveReaction?: (targetId: string) => void;
  onRemoveEmoji?: (targetId: string, emoji: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [resolvedTrackInfo, setResolvedTrackInfo] = useState<{ title: string; artist: string } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const hasImage = "image" in memory && memory.image !== undefined;

  // Fetch track info from Spotify oEmbed when music_url is present
  useEffect(() => {
    if (!memory.music_url || resolvedTrackInfo) return;
    let cancelled = false;
    fetchSpotifyTrackInfo(memory.music_url).then((info) => {
      if (!cancelled) setResolvedTrackInfo(info);
    });
    return () => { cancelled = true; };
  }, [memory.music_url, resolvedTrackInfo]);

  const hasAnyReactions = reactions && Object.values(reactions).some((c) => c > 0);

  return (
    <div ref={ref} className={`memory-row ${side} ${visible ? "is-visible" : ""}`}>
      <span className="memory-dot" aria-hidden="true">
        ♥
      </span>
      <article
        className={`memory-card ${hasImage ? "polaroid" : "text-card"}`}
        style={{
          transform: `perspective(700px) rotateX(${tilt.y}deg) rotateY(${tilt.x}deg) rotate(${side === "left" ? -1.5 : 1.5}deg)`,
        }}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setTilt({
            x: ((e.clientX - r.left) / r.width - 0.5) * 10,
            y: -((e.clientY - r.top) / r.height - 0.5) * 10,
          });
        }}
        onMouseLeave={() => setTilt({ x: 0, y: 0 })}
      >
        <span className="pin" aria-hidden="true" />
        {hasImage && <Photo src={memory.image} alt={memory.title} />}
        <h3>{memory.title}</h3>
        <time>{formatDate(memory.date)}</time>
        {memory.description && <p>“{memory.description}”</p>}
        {memory.music_url && onPlayMusic && (
          <MusicPlayButton
            trackId={extractSpotifyTrackId(memory.music_url!)}
            trackUri={trackUriFromMemory(memory.music_url!)}
            trackInfo={trackInfo ?? resolvedTrackInfo}
            isPlaying={isPlaying === true}
            onTogglePlay={() => onPlayMusic(trackUriFromMemory(memory.music_url!), memory.music_url!)}
          />
        )}
        <div className="memory-reactions-footer flex items-center justify-between mt-3 pt-2.5 border-t border-pink-200/50 bg-white dark:bg-card rounded-b-xl px-1.5 relative z-10 w-full">
          <ReactionPills targetId={memory.id} reactions={reactions} onReact={onReact || (() => {})} onRemoveEmoji={onRemoveEmoji} />
          {onReact && (
            <ReactionPicker
              targetId={memory.id}
              onReact={onReact}
              onRemoveReaction={onRemoveReaction}
              hasReactions={hasAnyReactions}
            />
          )}
        </div>
        {onDelete && (
          <Button
            variant="ghost"
            className="memory-delete"
            aria-label="Borrar recuerdo"
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        )}
      </article>
    </div>
  );
}

function AddMemory({
  memories,
  onSave,
  onClose,
}: {
  memories: Memory[];
  onSave: (memories: Memory[]) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
  const [musicUrl, setMusicUrl] = useState("");

  useEffect(() => {
    if (!file) {
      setPreview(undefined);
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [file]);

  const createMemoryMutation = useMutation({
    mutationFn: async (): Promise<Memory> => {
      const image = file ? await uploadImageToCloudinary(file) : undefined;
      const row = await insertMemory({
        title: title.trim(),
        date,
        description: description.trim(),
        image_url: image ?? null,
        music_url: musicUrl.trim() || null,
      });
      return toMemory(row);
    },
    onSuccess: (memory) => {
      onSave([...memories, memory]);
    },
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    createMemoryMutation.mutate();
  };

  return (
    <form className="memory-form letter" onSubmit={submit}>
      <div className="memory-form-head">
        <h2>Un nuevo recuerdo</h2>
        <Button
          type="button"
          variant="ghost"
          aria-label="Cerrar"
          disabled={createMemoryMutation.isPending}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <label htmlFor="memory-title">
        Título
        <input
          id="memory-title"
          value={title}
          required
          maxLength={80}
          disabled={createMemoryMutation.isPending}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label htmlFor="memory-date">
        Fecha
        <input
          id="memory-date"
          type="date"
          value={date}
          required
          disabled={createMemoryMutation.isPending}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <label htmlFor="memory-description">
        Descripción
        <textarea
          id="memory-description"
          value={description}
          required
          rows={3}
          disabled={createMemoryMutation.isPending}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label htmlFor="memory-image">
        Foto (opcional)
        <input
          id="memory-image"
          type="file"
          accept="image/*"
          disabled={createMemoryMutation.isPending}
          onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)}
        />
      </label>
      {preview && (
        <img className="memory-preview" src={preview} alt="Vista previa de la foto seleccionada" />
      )}
      <label htmlFor="memory-music">
        Música (Spotify, opcional)
        <input
          id="memory-music"
          type="url"
          placeholder="https://open.spotify.com/track/..."
          value={musicUrl}
          disabled={createMemoryMutation.isPending}
          onChange={(e) => setMusicUrl(e.target.value)}
        />
      </label>
      {createMemoryMutation.isError && (
        <p className="memory-form-error" role="alert">
          {createMemoryMutation.error.message}
        </p>
      )}
      <Button
        type="submit"
        variant="bloom"
        className="memory-save"
        disabled={createMemoryMutation.isPending}
      >
        {createMemoryMutation.isPending ? "Subiendo y guardando..." : "Guardar recuerdo ♡"}
      </Button>
    </form>
  );
}

async function exportPhotobook(memories: Memory[]) {
  const trackInfos = await Promise.all(
    memories.map((m) => (m.music_url ? fetchSpotifyTrackInfo(m.music_url) : Promise.resolve(null))),
  );

  const pages: string[] = [];
  const perPage = 4;
  for (let i = 0; i < memories.length; i += perPage) {
    const chunk = memories.slice(i, i + perPage);
    const cards = chunk
      .map((m, idx) => {
        const info = trackInfos[i + idx];
        const song = info ? `${info.artist} – ${info.title}` : m.music_url ? "Spotify" : "";
        const img = m.image ? `<img src="${m.image}" alt="${escapeHtml(m.title)}" />` : `<div class="photo-placeholder">tu foto aquí</div>`;
        return `
          <div class="photo">
            <div class="instant">
              <div class="date-stamp">${escapeHtml(formatDate(m.date))}</div>
              ${img}
            </div>
            <div class="caption">
              <h3>${escapeHtml(m.title)}</h3>
              ${m.description ? `<p>“${escapeHtml(m.description)}”</p>` : ""}
              ${song ? `<span class="song">♪ ${escapeHtml(song)}</span>` : ""}
            </div>
          </div>`;
      })
      .join("");

    pages.push(`<section class="page"><div class="grid">${cards}</div></section>`);
  }

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>Photobook</title>
<style>
  @page { size: letter; margin: 0.5in; }
  body { font-family: "Georgia", serif; background: #f5f0e8; margin: 0; }
  .page { page-break-after: always; min-height: 9in; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4in; }
  .photo { break-inside: avoid; }
  .instant { background: #fff; padding: 0.15in 0.15in 0.4in; box-shadow: 0 4px 12px rgba(0,0,0,.15); position: relative; transform: rotate(-1deg); }
  .instant:nth-child(even) { transform: rotate(1deg); }
  .date-stamp { position: absolute; top: 0.1in; left: 0.15in; background: rgba(0,0,0,.6); color: #fff; padding: 2px 6px; font-size: 10px; border-radius: 3px; z-index: 2; }
  .instant img, .photo-placeholder { width: 100%; aspect-ratio: 4/3; object-fit: cover; display: block; background: #eee; }
  .photo-placeholder { display:flex; align-items:center; justify-content:center; color:#999; font-style:italic; }
  .caption { margin-top: 0.1in; text-align: center; }
  .caption h3 { margin: 0; font-size: 14px; }
  .caption p { margin: 4px 0 0; font-size: 12px; font-style: italic; color: #555; }
  .song { display: block; margin-top: 4px; font-size: 11px; color: #888; }
  @media print { body { background: #fff; } }
</style>
</head>
<body>
${pages.join("")}
<script>window.onload = () => { setTimeout(() => window.print(), 500); };</script>
</body>
</html>`;

  const w = window.open("", "_blank");
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function AnniversaryBanner() {
  const [timeState, setTimeState] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, isFuture: false });

  useEffect(() => {
    const targetDate = new Date("2026-10-03T00:00:00");

    const updateCounter = () => {
      const now = new Date();
      const diffMs = now.getTime() - targetDate.getTime();
      const isFuture = diffMs < 0;
      const absDiff = Math.abs(diffMs);

      const days = Math.floor(absDiff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((absDiff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((absDiff / 1000 / 60) % 60);
      const seconds = Math.floor((absDiff / 1000) % 60);

      setTimeState({ days, hours, minutes, seconds, isFuture });
    };

    updateCounter();
    const interval = setInterval(updateCounter, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="anniversary-banner bg-white/90 dark:bg-card/90 backdrop-blur border border-pink-200/80 rounded-2xl p-5 my-3 text-center shadow-sm max-w-lg mx-auto">
      <p className="text-xs uppercase tracking-widest text-pink-500 font-semibold">
        Desde el 3 de octubre de 2026
      </p>
      <h3 className="text-2xl md:text-3xl font-serif font-bold text-pink-600 dark:text-pink-400 mt-1">
        {timeState.isFuture ? (
          <>Faltan <span className="text-pink-600">{timeState.days}</span> días para nuestro día ♡</>
        ) : (
          <><span className="text-pink-600">{timeState.days}</span> días, <span className="text-pink-600">{timeState.hours}</span>h <span className="text-pink-600">{timeState.minutes}</span>m <span className="text-pink-600">{timeState.seconds}</span>s juntos ♡</>
        )}
      </h3>
      <p className="text-sm italic text-muted-foreground mt-1">
        cada segundo cuenta a tu lado
      </p>
    </div>
  );
}

type CustomDateItem = {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  time?: string; // HH:mm
};

let notificationPermissionRequest: Promise<boolean> | null = null;
let notificationPermissionDenied = false;

async function ensureLocalNotificationPermission(): Promise<boolean> {
  const currentPermission = await LocalNotifications.checkPermissions();
  if (currentPermission.display === "granted") {
    notificationPermissionDenied = false;
    return true;
  }
  if (notificationPermissionDenied) return false;

  if (!notificationPermissionRequest) {
    notificationPermissionRequest = LocalNotifications.requestPermissions()
      .then((permission) => {
        notificationPermissionDenied = permission.display !== "granted";
        if (notificationPermissionDenied) {
          console.warn("[Reminder] Notification permission was not granted.");
        }
        return !notificationPermissionDenied;
      })
      .finally(() => {
        notificationPermissionRequest = null;
      });
  }

  return notificationPermissionRequest;
}

function notificationIdForDate(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619) >>> 0;
  }
  return (hash % 2147483646) + 1;
}

async function requestAndroidCalendarReminderSync(): Promise<boolean> {
  if (Capacitor.getPlatform() !== "android") return false;

  try {
    await CalendarReminderSync.syncNow();
    return true;
  } catch (error) {
    console.error("[Reminder] Could not start Android calendar sync:", error);
    return false;
  }
}

async function scheduleReminderNotification(item: CustomDateItem): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  const time = item.time || "20:00";
  const target = new Date(`${item.date}T${time}:00`);
  if (!Number.isFinite(target.getTime()) || target.getTime() <= Date.now()) return;

  if (
    Capacitor.getPlatform() === "android" &&
    !item.id.startsWith("local-") &&
    (await requestAndroidCalendarReminderSync())
  ) {
    return;
  }

  try {
    if (!(await ensureLocalNotificationPermission())) return;
    await LocalNotifications.schedule({
      notifications: [
        {
          title: "❤️ ¡Hoy tienen una cita / plan especial!",
          body: `"${item.title}" a las ${time}`,
          id: notificationIdForDate(item.id),
          schedule: { at: target },
        },
      ],
    });
  } catch (error) {
    console.error("[Reminder] Error scheduling calendar notification:", error);
  }
}

async function cancelReminderNotification(id: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (
    Capacitor.getPlatform() === "android" &&
    !id.startsWith("local-") &&
    (await requestAndroidCalendarReminderSync())
  ) {
    return;
  }

  try {
    await LocalNotifications.cancel({
      notifications: [{ id: notificationIdForDate(id) }],
    });
  } catch (error) {
    console.error("[Reminder] Error cancelling calendar notification:", error);
  }
}

function readLocalCalendarDates(): CustomDateItem[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem("custom_love_dates");
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomDateItem =>
        typeof item === "object" &&
        item !== null &&
        "id" in item &&
        typeof item.id === "string" &&
        "date" in item &&
        typeof item.date === "string" &&
        "title" in item &&
        typeof item.title === "string" &&
        (!("time" in item) || typeof item.time === "string"),
    );
  } catch (error) {
    console.error("[Reminder] Could not read saved calendar dates:", error);
    return [];
  }
}

function LoveCalendar({ memories }: { memories: Memory[] }) {
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);
  const [customDates, setCustomDates] = useState<CustomDateItem[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("custom_love_dates");
        return saved ? JSON.parse(saved) : [];
      } catch {
        return [];
      }
    }
    return [];
  });
  const initialCustomDates = useRef(customDates);
  const [calendarSyncStatus, setCalendarSyncStatus] = useState<"syncing" | "synced" | "local">("syncing");
  const [newTitle, setNewTitle] = useState("");
  const [newTime, setNewTime] = useState("20:00");
  const [isAddingDate, setIsAddingDate] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    const mergeDates = (...groups: CustomDateItem[][]) => {
      const byId = new Map<string, CustomDateItem>();
      const eventKeys = new Set<string>();
      for (const item of groups.flat()) {
        const eventKey = `${item.date}|${item.title}|${item.time ?? ""}`;
        if (!byId.has(item.id) && !eventKeys.has(eventKey)) {
          byId.set(item.id, item);
          eventKeys.add(eventKey);
        }
      }
      return [...byId.values()];
    };

    try {
      unsubscribe = subscribeToSpecialDates(
        (date) => {
          const item: CustomDateItem = {
            id: date.id,
            date: date.date,
            title: date.title,
            ...(date.time ? { time: date.time } : {}),
          };
          setCustomDates((prev) => mergeDates(prev, [item]));
        },
        (id) => setCustomDates((prev) => prev.filter((item) => item.id !== id)),
      );
    } catch (error) {
      console.error("[Calendar] Could not subscribe to shared dates:", error);
    }

    const syncDates = async () => {
      try {
        const remoteDates = await fetchSpecialDates();
        if (cancelled) return;

        const datesToDisplay: CustomDateItem[] = remoteDates.map((date) => ({
          id: date.id,
          date: date.date,
          title: date.title,
          ...(date.time ? { time: date.time } : {}),
        }));
        let hasLocalOnlyDates = false;
        for (const localDate of initialCustomDates.current) {
          const alreadyShared = remoteDates.some(
            (remoteDate) =>
              remoteDate.date === localDate.date &&
              remoteDate.title === localDate.title &&
              (remoteDate.time ?? "") === (localDate.time ?? ""),
          );
          if (alreadyShared) continue;

          try {
            const sharedDate = await insertSpecialDate({
              date: localDate.date,
              title: localDate.title,
              ...(localDate.time ? { time: localDate.time } : {}),
            });
            datesToDisplay.push({
              id: sharedDate.id,
              date: sharedDate.date,
              title: sharedDate.title,
              ...(sharedDate.time ? { time: sharedDate.time } : {}),
            });
          } catch (error) {
            console.error("[Calendar] Could not sync a saved local date:", error);
            datesToDisplay.push(localDate);
            hasLocalOnlyDates = true;
          }
        }

        if (cancelled) return;
        setCustomDates((prev) => mergeDates(datesToDisplay, prev));
        setCalendarSyncStatus(hasLocalOnlyDates ? "local" : "synced");
      } catch (error) {
        console.error("[Calendar] Could not load shared dates:", error);
        if (!cancelled) setCalendarSyncStatus("local");
      }
    };

    void syncDates();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("custom_love_dates", JSON.stringify(customDates));
    } catch {
      console.error("[Calendar] Could not save dates to this device.");
    }
  }, [customDates]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const monthNames = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfWeek = (new Date(year, month, 1).getDay() + 6) % 7; // Monday = 0

  const prevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
    setSelectedDateStr(null);
    setIsAddingDate(false);
  };

  const nextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
    setSelectedDateStr(null);
    setIsAddingDate(false);
  };

  const memoryDates = new Set(memories.map((m) => m.date));
  const customDateSet = new Set(customDates.map((cd) => cd.date));
  const anniversaryDateStr = "2026-10-03";

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const visibleMonthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthlyDateCount = new Set(
    customDates
      .filter((date) => date.date.startsWith(`${visibleMonthPrefix}-`))
      .map((date) => `${date.date}|${date.title}|${date.time ?? "20:00"}`),
  ).size;
  const specialDateToday =
    todayStr === anniversaryDateStr ||
    customDates.some((date) => date.date === todayStr);

  const handleDayClick = (dayNum: number) => {
    const formattedMonth = String(month + 1).padStart(2, "0");
    const formattedDay = String(dayNum).padStart(2, "0");
    const dateStr = `${year}-${formattedMonth}-${formattedDay}`;
    setSelectedDateStr(dateStr === selectedDateStr ? null : dateStr);
    setIsAddingDate(false);
    setNewTitle("");
    setNewTime("20:00");
  };

  const handleAddCustomDate = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDateStr || !newTitle.trim()) return;

    const localItem: CustomDateItem = {
      id: `local-${Date.now()}`,
      date: selectedDateStr,
      title: newTitle.trim(),
      time: newTime || "20:00",
    };

    setCalendarSyncStatus("syncing");
    let savedItem = localItem;
    try {
      const sharedDate = await insertSpecialDate({
        date: localItem.date,
        title: localItem.title,
        ...(localItem.time ? { time: localItem.time } : {}),
      });
      savedItem = {
        id: sharedDate.id,
        date: sharedDate.date,
        title: sharedDate.title,
        ...(sharedDate.time ? { time: sharedDate.time } : {}),
      };
      setCalendarSyncStatus("synced");
    } catch (error) {
      console.error("[Calendar] Could not share this date; saving it on this device instead:", error);
      setCalendarSyncStatus("local");
    }

    setCustomDates((prev) => {
      const alreadyAdded = prev.some(
        (item) =>
          item.id === savedItem.id ||
          (item.date === savedItem.date &&
            item.title === savedItem.title &&
            (item.time ?? "") === (savedItem.time ?? "")),
      );
      return alreadyAdded ? prev : [...prev, savedItem];
    });
    void scheduleReminderNotification(savedItem);
    setNewTitle("");
    setNewTime("20:00");
    setIsAddingDate(false);
  };

  const handleDeleteCustomDate = async (id: string) => {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      try {
        await deleteSpecialDate(id);
      } catch (error) {
        console.error("[Calendar] Could not delete the shared date:", error);
        setCalendarSyncStatus("local");
        return;
      }
    } else {
      setCalendarSyncStatus("local");
    }
    void cancelReminderNotification(id);
    setCustomDates((prev) => prev.filter((cd) => cd.id !== id));
  };

  const selectedMemories = selectedDateStr
    ? memories.filter((m) => m.date === selectedDateStr)
    : [];

  const selectedCustomDates = selectedDateStr
    ? customDates.filter((cd) => cd.date === selectedDateStr)
    : [];

  return (
    <div className="love-calendar mt-4 bg-pink-50/80 dark:bg-card/80 rounded-2xl p-5 border border-pink-200/80 shadow-sm">
      <div className="calendar-header-title text-center mb-4 pb-3 border-b border-pink-200/60">
        <h4 className="font-serif font-bold text-base md:text-lg text-pink-600 dark:text-pink-400 flex items-center justify-center gap-1.5">
          <span>📅</span> Calendario de Fechas Especiales
        </h4>
        <p className="text-xs text-muted-foreground italic mt-0.5">
          Guarda nuestras citas, viajes y próximos planes juntos ♡
        </p>
        <RelationshipPets
          monthlyDateCount={monthlyDateCount}
          monthLabel={monthNames[month] ?? "Mes"}
          specialDateToday={specialDateToday}
        />
        <p className={`calendar-sync-status calendar-sync-${calendarSyncStatus}`} role="status" aria-live="polite">
          {calendarSyncStatus === "syncing"
            ? "Sincronizando calendario…"
            : calendarSyncStatus === "synced"
              ? "Citas compartidas entre dispositivos ♡"
              : "No se puede sincronizar; las citas quedan guardadas en este dispositivo"}
        </p>
      </div>

      <div className="flex items-center justify-between mb-4 px-1">
        <button
          onClick={prevMonth}
          className="p-2 rounded-full hover:bg-pink-100 text-pink-700 dark:hover:bg-pink-950 text-sm font-bold transition-colors"
          aria-label="Mes anterior"
        >
          ◀
        </button>
        <span className="font-serif font-bold text-base md:text-lg text-pink-600 dark:text-pink-400">
          {monthNames[month]} {year}
        </span>
        <button
          onClick={nextMonth}
          className="p-2 rounded-full hover:bg-pink-100 text-pink-700 dark:hover:bg-pink-950 text-sm font-bold transition-colors"
          aria-label="Mes siguiente"
        >
          ▶
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-bold text-pink-500/90 mb-2">
        <span>Lu</span><span>Ma</span><span>Mi</span><span>Ju</span><span>Vi</span><span>Sá</span><span>Do</span>
      </div>

      <div className="grid grid-cols-7 gap-1.5 text-center text-sm">
        {Array.from({ length: firstDayOfWeek }).map((_, i) => (
          <div key={`empty-${i}`} />
        ))}

        {Array.from({ length: daysInMonth }).map((_, i) => {
          const dayNum = i + 1;
          const formattedMonth = String(month + 1).padStart(2, "0");
          const formattedDay = String(dayNum).padStart(2, "0");
          const dateStr = `${year}-${formattedMonth}-${formattedDay}`;

          const isToday = dateStr === todayStr;
          const isAnniversary = dateStr === anniversaryDateStr;
          const hasMemory = memoryDates.has(dateStr);
          const hasCustomDate = customDateSet.has(dateStr);
          const isSelected = dateStr === selectedDateStr;

          return (
            <button
              key={dayNum}
              onClick={() => handleDayClick(dayNum)}
              className={`h-9 w-9 mx-auto rounded-full flex flex-col items-center justify-center transition-all relative text-sm font-medium ${
                isSelected
                  ? "bg-pink-500 text-white font-bold shadow-md scale-105"
                  : isToday
                  ? "ring-2 ring-pink-500 font-bold text-pink-600 bg-pink-100/90 shadow-sm"
                  : isAnniversary
                  ? "bg-pink-200 dark:bg-pink-900/80 text-pink-700 dark:text-pink-300 font-bold border border-pink-400/50"
                  : hasCustomDate || hasMemory
                  ? "bg-pink-100 dark:bg-pink-950/80 text-pink-900 dark:text-pink-200 font-bold"
                  : "hover:bg-pink-100/50 text-foreground"
              }`}
            >
              <span>{dayNum}</span>
              {isToday && !isSelected && (
                <span className="text-[7px] leading-none uppercase font-extrabold text-pink-600 absolute -top-1 bg-white dark:bg-card px-1 rounded-full border border-pink-300 shadow-2xs">HOY</span>
              )}
              {(isAnniversary || hasCustomDate || hasMemory) && !isSelected && (
                <span className="text-[9px] leading-none text-pink-500 absolute -bottom-0.5">♥</span>
              )}
            </button>
          );
        })}
      </div>

      {selectedDateStr && (
        <div className="mt-4 pt-4 border-t border-pink-200/80 text-left text-sm">
          <div className="flex items-center justify-between mb-2">
            <p className="font-bold text-pink-600 dark:text-pink-400 text-sm">
              {formatDate(selectedDateStr)}:
            </p>
            <button
              onClick={() => setIsAddingDate(!isAddingDate)}
              className="text-xs text-pink-600 hover:text-pink-800 font-semibold hover:underline flex items-center gap-1"
            >
              {isAddingDate ? "Cancelar" : "+ Recordatorio / Cita"}
            </button>
          </div>

          {isAddingDate && (
            <form onSubmit={handleAddCustomDate} className="calendar-date-form my-3 space-y-2 bg-white/90 dark:bg-card p-3 rounded-2xl border border-pink-200 shadow-sm">
              <input
                type="text"
                placeholder="Ej: Cita en restaurante, Viaje juntos..."
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                maxLength={45}
                required
                className="w-full text-sm p-2 rounded-xl border border-pink-200 focus:outline-none focus:ring-1 focus:ring-pink-400 bg-transparent"
              />
              <div className="calendar-form-controls">
                <label className="calendar-time-label text-xs font-semibold text-muted-foreground flex items-center gap-1">
                  ⏰ Hora:
                  <input
                    type="time"
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="calendar-time-input text-xs p-1.5 rounded-lg border border-pink-200 focus:outline-none focus:ring-1 focus:ring-pink-400 bg-transparent ml-1"
                  />
                </label>
                <Button type="submit" size="sm" className="calendar-save-button text-xs h-8 px-4 bg-pink-500 hover:bg-pink-600 text-white rounded-xl">
                  Guardar cita ♡
                </Button>
              </div>
            </form>
          )}

          {selectedDateStr === anniversaryDateStr && (
            <p className="text-pink-600 font-semibold mb-2 text-sm">
              ❤️ ¡Nuestro Aniversario Especial!
            </p>
          )}

          {selectedCustomDates.length > 0 && (
            <ul className="space-y-1.5 my-2">
              {selectedCustomDates.map((cd) => (
                <li key={cd.id} className="text-pink-800 dark:text-pink-200 flex items-center justify-between gap-2 bg-pink-100/70 dark:bg-pink-950/60 p-2 px-3 rounded-xl text-xs font-medium">
                  <span className="flex items-center gap-1.5">
                    <span className="text-pink-500 text-xs">♥</span>
                    <span>{cd.title}</span>
                    {cd.time && <span className="text-[11px] text-pink-500 font-semibold ml-1">({cd.time})</span>}
                  </span>
                  <button
                    onClick={() => handleDeleteCustomDate(cd.id)}
                    className="text-pink-400 hover:text-pink-600 text-xs p-1"
                    aria-label="Borrar fecha"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          {selectedMemories.length > 0 && (
            <ul className="space-y-1.5 my-2">
              {selectedMemories.map((m) => (
                <li key={m.id} className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <span className="text-pink-500 text-xs">📸</span>
                  <span>{m.title}</span>
                </li>
              ))}
            </ul>
          )}

          {selectedCustomDates.length === 0 && selectedMemories.length === 0 && selectedDateStr !== anniversaryDateStr && !isAddingDate && (
            <p className="text-muted-foreground italic text-xs">Sin eventos guardados en esta fecha.</p>
          )}
        </div>
      )}
    </div>
  );
}

// Helper function to send Android native notifications
async function sendNativeNotification(title: string, body?: string) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted") {
      await LocalNotifications.requestPermissions();
    }
    await LocalNotifications.schedule({
      notifications: [
        {
          title,
          body: body || "Entra a la app para descubrirlo ♡",
          id: Math.floor(Math.random() * 100000),
          schedule: { at: new Date(Date.now() + 200) },
        },
      ],
    });
  } catch (err) {
    console.error("[Notifications] Error triggering notification:", err);
  }
}

type BucketItem = {
  id: string;
  title: string;
  category: "viajes" | "citas" | "aventuras";
  done: boolean;
};

function BucketListSection() {
  const [items, setItems] = useState<BucketItem[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("love_bucket_list");
        return saved ? JSON.parse(saved) : [
          { id: "1", title: "Ver el atardecer en la playa 🏖️", category: "viajes", done: false },
          { id: "2", title: "Cita de sushi casero 🍕", category: "citas", done: false },
          { id: "3", title: "Acampar bajo las estrellas 🌟", category: "aventuras", done: false },
        ];
      } catch {
        return [];
      }
    }
    return [];
  });

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<"viajes" | "citas" | "aventuras">("citas");
  const [activeTab, setActiveTab] = useState<"todas" | "viajes" | "citas" | "aventuras">("todas");

  useEffect(() => {
    let cancelled = false;
    fetchBucketList().then((rows) => {
      if (!cancelled && rows && rows.length > 0) {
        setItems(rows.map((r) => ({ id: r.id, title: r.title, category: r.category as any, done: r.done })));
      }
    });

    const unsubscribe = subscribeToBucketList(
      (newItem) => {
        if (cancelled) return;
        setItems((prev) => {
          if (prev.some((i) => i.id === newItem.id)) return prev;
          sendNativeNotification("✨ ¡Nuevo deseo en la Bucket List!", `"${newItem.title}"`);
          return [...prev, { id: newItem.id, title: newItem.title, category: newItem.category as any, done: newItem.done }];
        });
      },
      (updatedItem) => {
        if (cancelled) return;
        setItems((prev) => prev.map((i) => i.id === updatedItem.id ? { ...i, done: updatedItem.done } : i));
      },
      (deletedId) => {
        if (cancelled) return;
        setItems((prev) => prev.filter((i) => i.id !== deletedId));
      }
    );

    return () => { cancelled = true; unsubscribe(); };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("love_bucket_list", JSON.stringify(items));
    } catch {}
  }, [items]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const added = await insertBucketItem(title.trim(), category);
    setItems((prev) => {
      if (prev.some((i) => i.id === added.id)) return prev;
      return [...prev, { id: added.id, title: added.title, category: added.category as any, done: added.done }];
    });
    setTitle("");
  };

  const toggleDone = (id: string) => {
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
    setItems((prev) => prev.map((item) => {
      if (item.id === id) {
        const nextDone = !item.done;
        toggleBucketItem(id, nextDone);
        return { ...item, done: nextDone };
      }
      return item;
    }));
  };

  const deleteItem = (id: string) => {
    deleteBucketItem(id);
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const filtered = activeTab === "todas" ? items : items.filter((i) => i.category === activeTab);

  return (
    <div className="bucket-list mt-4 bg-pink-50/80 dark:bg-card/80 rounded-2xl p-4 border border-pink-200/80 shadow-sm text-left">
      <div className="text-center mb-3">
        <h4 className="font-serif font-bold text-base text-pink-600 dark:text-pink-400 flex items-center justify-center gap-1.5">
          <span>✨</span> Nuestra Bucket List & Planes
        </h4>
        <p className="text-xs text-muted-foreground italic">Sueños y metas por cumplir juntos ♡</p>
      </div>

      <div className="flex gap-1 mb-3 overflow-x-auto pb-1 text-xs">
        {(["todas", "citas", "viajes", "aventuras"] as const).map((cat) => (
          <button
            key={cat}
            onClick={() => setActiveTab(cat)}
            className={`px-2.5 py-1 rounded-full capitalize text-xs font-semibold transition-all ${
              activeTab === cat
                ? "bg-pink-500 text-white shadow-xs"
                : "bg-white/80 text-muted-foreground hover:bg-pink-100"
            }`}
          >
            {cat === "todas" ? "Todas ✨" : cat === "citas" ? "Citas 🍕" : cat === "viajes" ? "Viajes 🏖️" : "Aventuras 🌟"}
          </button>
        ))}
      </div>

      <form onSubmit={handleAdd} className="mb-3 space-y-2 bg-white/90 dark:bg-card p-2.5 rounded-xl border border-pink-200">
        <input
          type="text"
          placeholder="Ej: Ir a un concierto juntas, Viajar a París..."
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          className="w-full text-xs p-2 rounded-lg border border-pink-200 focus:outline-none focus:ring-1 focus:ring-pink-400 bg-transparent"
        />
        <div className="flex items-center justify-between gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as any)}
            className="text-xs p-1.5 rounded-lg border border-pink-200 bg-transparent"
          >
            <option value="citas">🍕 Citas</option>
            <option value="viajes">🏖️ Viajes</option>
            <option value="aventuras">🌟 Aventuras</option>
          </select>
          <Button type="submit" size="sm" className="text-xs h-7 px-3 bg-pink-500 hover:bg-pink-600 text-white rounded-lg">
            + Añadir deseo ♡
          </Button>
        </div>
      </form>

      <ul className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
        {filtered.map((item) => (
          <li
            key={item.id}
            className={`flex items-center justify-between p-2 rounded-xl text-xs transition-all ${
              item.done
                ? "bg-pink-100/50 line-through text-muted-foreground opacity-75"
                : "bg-white/90 dark:bg-card border border-pink-100 text-foreground"
            }`}
          >
            <label className="flex items-center gap-2 cursor-pointer flex-1 mr-2">
              <input
                type="checkbox"
                checked={item.done}
                onChange={() => toggleDone(item.id)}
                className="accent-pink-500 rounded h-3.5 w-3.5"
              />
              <span className="font-medium">{item.title}</span>
            </label>
            <button
              onClick={() => deleteItem(item.id)}
              className="text-pink-400 hover:text-pink-600 p-0.5 text-xs"
              aria-label="Borrar"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type RecipeItem = {
  id: string;
  name: string;
  category: "cenas" | "postres" | "desayunos";
  notes?: string;
};

function RecipesSection() {
  const [recipes, setRecipes] = useState<RecipeItem[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("love_recipes");
        return saved ? JSON.parse(saved) : [
          { id: "1", name: "Pasta Carbonara casera 🍝", category: "cenas", notes: "Extra queso parmesano" },
          { id: "2", name: "Galletas de chispas de chocolate 🍰", category: "postres", notes: "15 min al horno a 180°C" },
        ];
      } catch {
        return [];
      }
    }
    return [];
  });

  const [name, setName] = useState("");
  const [category, setCategory] = useState<"cenas" | "postres" | "desayunos">("cenas");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchRecipes().then((rows) => {
      if (!cancelled && rows && rows.length > 0) {
        setRecipes(rows.map((r) => ({ id: r.id, name: r.name, category: r.category as any, notes: r.notes ?? undefined })));
      }
    });

    const unsubscribe = subscribeToRecipes(
      (newRecipe) => {
        if (cancelled) return;
        setRecipes((prev) => {
          if (prev.some((r) => r.id === newRecipe.id)) return prev;
          sendNativeNotification("🍳 ¡Nueva receta añadida!", `"${newRecipe.name}"`);
          return [...prev, { id: newRecipe.id, name: newRecipe.name, category: newRecipe.category as any, notes: newRecipe.notes ?? undefined }];
        });
      },
      (deletedId) => {
        if (cancelled) return;
        setRecipes((prev) => prev.filter((r) => r.id !== deletedId));
      }
    );

    return () => { cancelled = true; unsubscribe(); };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("love_recipes", JSON.stringify(recipes));
    } catch {}
  }, [recipes]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const added = await insertRecipe(name.trim(), category, notes.trim() || undefined);
    setRecipes((prev) => {
      if (prev.some((r) => r.id === added.id)) return prev;
      return [...prev, { id: added.id, name: added.name, category: added.category as any, notes: added.notes ?? undefined }];
    });
    setName("");
    setNotes("");
  };

  const deleteRecipe = (id: string) => {
    deleteRecipeSupabase(id);
    setRecipes((prev) => prev.filter((r) => r.id !== id));
  };

  return (
    <div className="recipes-section mt-4 bg-pink-50/80 dark:bg-card/80 rounded-2xl p-4 border border-pink-200/80 shadow-sm text-left">
      <div className="text-center mb-3">
        <h4 className="font-serif font-bold text-base text-pink-600 dark:text-pink-400 flex items-center justify-center gap-1.5">
          <span>🍳</span> Nuestras Recetas Favoritas
        </h4>
        <p className="text-xs text-muted-foreground italic">Platos que nos encanta cocinar juntos ♡</p>
      </div>

      <form onSubmit={handleAdd} className="mb-3 space-y-2 bg-white/90 dark:bg-card p-2.5 rounded-xl border border-pink-200">
        <input
          type="text"
          placeholder="Nombre de la receta / plato..."
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          className="w-full text-xs p-2 rounded-lg border border-pink-200 focus:outline-none focus:ring-1 focus:ring-pink-400 bg-transparent"
        />
        <input
          type="text"
          placeholder="Notas / Ingredientes secretos (opcional)..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full text-xs p-1.5 rounded-lg border border-pink-200 focus:outline-none focus:ring-1 focus:ring-pink-400 bg-transparent"
        />
        <div className="flex items-center justify-between gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as any)}
            className="text-xs p-1.5 rounded-lg border border-pink-200 bg-transparent"
          >
            <option value="cenas">🍝 Cenas</option>
            <option value="postres">🍰 Postres</option>
            <option value="desayunos">🥞 Desayunos</option>
          </select>
          <Button type="submit" size="sm" className="text-xs h-7 px-3 bg-pink-500 hover:bg-pink-600 text-white rounded-lg">
            + Añadir receta ♡
          </Button>
        </div>
      </form>

      <ul className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
        {recipes.map((r) => (
          <li key={r.id} className="p-2 bg-white/90 dark:bg-card rounded-xl border border-pink-100 text-xs flex justify-between items-start">
            <div>
              <p className="font-bold text-pink-700 dark:text-pink-300">{r.name}</p>
              {r.notes && <p className="text-[11px] text-muted-foreground italic mt-0.5">{r.notes}</p>}
            </div>
            <button
              onClick={() => deleteRecipe(r.id)}
              className="text-pink-400 hover:text-pink-600 text-xs p-0.5 ml-2 shrink-0"
              aria-label="Borrar"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type WatchItem = {
  id: string;
  title: string;
  watched: boolean;
  rating?: number;
};

function WatchlistSection() {
  const [shows, setShows] = useState<WatchItem[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("love_watchlist");
        return saved ? JSON.parse(saved) : [
          { id: "1", title: "Interstellar 🍿", watched: true, rating: 5 },
          { id: "2", title: "La La Land 🎭", watched: false },
        ];
      } catch {
        return [];
      }
    }
    return [];
  });

  const [title, setTitle] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchWatchlist().then((rows) => {
      if (!cancelled && rows && rows.length > 0) {
        setShows(rows.map((r) => ({ id: r.id, title: r.title, watched: r.watched, rating: r.rating ?? undefined })));
      }
    });

    const unsubscribe = subscribeToWatchlist(
      (newItem) => {
        if (cancelled) return;
        setShows((prev) => {
          if (prev.some((s) => s.id === newItem.id)) return prev;
          sendNativeNotification("🎬 ¡Nueva película en la lista!", `"${newItem.title}"`);
          return [...prev, { id: newItem.id, title: newItem.title, watched: newItem.watched, rating: newItem.rating ?? undefined }];
        });
      },
      (updatedItem) => {
        if (cancelled) return;
        setShows((prev) => prev.map((s) => s.id === updatedItem.id ? { ...s, watched: updatedItem.watched, rating: updatedItem.rating ?? undefined } : s));
      },
      (deletedId) => {
        if (cancelled) return;
        setShows((prev) => prev.filter((s) => s.id !== deletedId));
      }
    );

    return () => { cancelled = true; unsubscribe(); };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("love_watchlist", JSON.stringify(shows));
    } catch {}
  }, [shows]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const added = await insertWatchItem(title.trim());
    setShows((prev) => {
      if (prev.some((s) => s.id === added.id)) return prev;
      return [...prev, { id: added.id, title: added.title, watched: added.watched }];
    });
    setTitle("");
  };

  const toggleWatched = (id: string) => {
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
    setShows((prev) => prev.map((s) => {
      if (s.id === id) {
        const nextWatched = !s.watched;
        const nextRating = nextWatched ? 5 : undefined;
        updateWatchItem(id, nextWatched, nextRating);
        return { ...s, watched: nextWatched, rating: nextRating };
      }
      return s;
    }));
  };

  const setRating = (id: string, rating: number) => {
    setShows((prev) => prev.map((s) => {
      if (s.id === id) {
        updateWatchItem(id, s.watched, rating);
        return { ...s, rating };
      }
      return s;
    }));
  };

  const deleteShow = (id: string) => {
    deleteWatchItem(id);
    setShows((prev) => prev.filter((s) => s.id !== id));
  };

  return (
    <div className="watchlist-section mt-4 bg-pink-50/80 dark:bg-card/80 rounded-2xl p-4 border border-pink-200/80 shadow-sm text-left">
      <div className="text-center mb-3">
        <h4 className="font-serif font-bold text-base text-pink-600 dark:text-pink-400 flex items-center justify-center gap-1.5">
          <span>🎬</span> Lista de Pelis & Series
        </h4>
        <p className="text-xs text-muted-foreground italic">Noches de cine juntos ♡</p>
      </div>

      <form onSubmit={handleAdd} className="mb-3 flex gap-2 bg-white/90 dark:bg-card p-2 rounded-xl border border-pink-200">
        <input
          type="text"
          placeholder="Nombre de la película o serie..."
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          className="flex-1 text-xs p-1.5 rounded-lg border border-pink-200 focus:outline-none focus:ring-1 focus:ring-pink-400 bg-transparent"
        />
        <Button type="submit" size="sm" className="text-xs h-7 px-3 bg-pink-500 hover:bg-pink-600 text-white rounded-lg shrink-0">
          + Añadir ♡
        </Button>
      </form>

      <ul className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
        {shows.map((item) => (
          <li
            key={item.id}
            className={`p-2 rounded-xl text-xs flex items-center justify-between transition-all ${
              item.watched
                ? "bg-pink-100/50 border border-pink-200/50"
                : "bg-white/90 dark:bg-card border border-pink-100"
            }`}
          >
            <div className="flex items-center gap-2 flex-1 mr-2">
              <input
                type="checkbox"
                checked={item.watched}
                onChange={() => toggleWatched(item.id)}
                className="accent-pink-500 rounded h-3.5 w-3.5 cursor-pointer"
              />
              <span className={`font-semibold ${item.watched ? "line-through text-muted-foreground" : "text-pink-900 dark:text-pink-200"}`}>
                {item.title}
              </span>
            </div>

            {item.watched && (
              <div className="flex items-center gap-0.5 mr-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    onClick={() => setRating(item.id, star)}
                    className="text-xs transition-transform hover:scale-125"
                  >
                    {star <= (item.rating || 0) ? "❤️" : "🤍"}
                  </button>
                ))}
              </div>
            )}

            <button
              onClick={() => deleteShow(item.id)}
              className="text-pink-400 hover:text-pink-600 text-xs p-0.5"
              aria-label="Borrar"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LoveModal({
  isOpen,
  onClose,
  memories,
  activeTab,
  onTabChange,
}: {
  isOpen: boolean;
  onClose: () => void;
  memories: Memory[];
  activeTab: "calendario" | "bucket" | "recetas" | "pelis";
  onTabChange: (tab: "calendario" | "bucket" | "recetas" | "pelis") => void;
}) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white/95 dark:bg-card/95 backdrop-blur border border-pink-200/80 rounded-3xl p-5 sm:p-7 shadow-2xl max-w-md md:max-w-lg w-full max-h-[92vh] overflow-y-auto text-center relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-3.5 right-3.5 z-20 p-1.5 rounded-full bg-pink-100/80 hover:bg-pink-200 text-pink-700 transition-colors border border-pink-200/80 shadow-xs"
          aria-label="Cerrar"
        >
          <X size={18} />
        </button>

        <div className="flex justify-center gap-1.5 mb-3 p-1 bg-pink-100/60 dark:bg-pink-950/60 rounded-full text-xs font-semibold max-w-sm mx-auto">
          <button
            onClick={() => onTabChange("calendario")}
            className={`px-3 py-1.5 rounded-full transition-all flex items-center gap-1 ${
              activeTab === "calendario" ? "bg-pink-500 text-white shadow-xs font-bold" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            📅 <span className="hidden sm:inline">Calendario</span>
          </button>
          <button
            onClick={() => onTabChange("bucket")}
            className={`px-3 py-1.5 rounded-full transition-all flex items-center gap-1 ${
              activeTab === "bucket" ? "bg-pink-500 text-white shadow-xs font-bold" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            ✨ <span className="hidden sm:inline">Deseos</span>
          </button>
          <button
            onClick={() => onTabChange("recetas")}
            className={`px-3 py-1.5 rounded-full transition-all flex items-center gap-1 ${
              activeTab === "recetas" ? "bg-pink-500 text-white shadow-xs font-bold" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            🍳 <span className="hidden sm:inline">Recetas</span>
          </button>
          <button
            onClick={() => onTabChange("pelis")}
            className={`px-3 py-1.5 rounded-full transition-all flex items-center gap-1 ${
              activeTab === "pelis" ? "bg-pink-500 text-white shadow-xs font-bold" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            🎬 <span className="hidden sm:inline">Pelis</span>
          </button>
        </div>

        {activeTab === "calendario" && (
          <>
            <AnniversaryBanner />
            <LoveCalendar memories={memories} />
          </>
        )}

        {activeTab === "bucket" && <BucketListSection />}
        {activeTab === "recetas" && <RecipesSection />}
        {activeTab === "pelis" && <WatchlistSection />}
      </div>
    </div>
  );
}

function FloatingSpeedDialMenu({
  onOpenTab,
  onRefresh,
}: {
  onOpenTab: (tab: "calendario" | "bucket" | "recetas" | "pelis") => void;
  onRefresh: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const handleToggle = () => {
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
    }
    setExpanded((prev) => !prev);
  };

  const handleSelectTab = (tab: "calendario" | "bucket" | "recetas" | "pelis") => {
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
    setExpanded(false);
    onOpenTab(tab);
  };

  const handleRefreshClick = () => {
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
    }
    setExpanded(false);
    onRefresh();
  };

  return (
    <div className="fixed right-4 bottom-20 z-40 flex flex-col items-center gap-3">
      {expanded && (
        <div className="flex flex-col items-center gap-2.5 animate-in slide-in-from-bottom-5 duration-200">
          <button
            onClick={handleRefreshClick}
            className="w-12 h-12 rounded-full bg-white dark:bg-card text-pink-600 dark:text-pink-400 border border-pink-200 shadow-xl shadow-pink-500/10 hover:scale-110 active:scale-95 transition-all flex items-center justify-center"
            title="Actualizar datos"
            aria-label="Actualizar datos"
          >
            <RotateCcw size={20} className="text-pink-600 dark:text-pink-400" />
          </button>

          <button
            onClick={() => handleSelectTab("pelis")}
            className="w-12 h-12 rounded-full bg-gradient-to-tr from-pink-400 to-rose-400 text-white border-2 border-white shadow-xl shadow-pink-500/15 hover:scale-110 active:scale-95 transition-all flex items-center justify-center text-lg"
            title="Pelis & Series"
            aria-label="Pelis & Series"
          >
            🎬
          </button>

          <button
            onClick={() => handleSelectTab("recetas")}
            className="w-12 h-12 rounded-full bg-gradient-to-tr from-pink-400 to-rose-400 text-white border-2 border-white shadow-xl shadow-pink-500/15 hover:scale-110 active:scale-95 transition-all flex items-center justify-center text-lg"
            title="Recetas Favoritas"
            aria-label="Recetas Favoritas"
          >
            🍳
          </button>

          <button
            onClick={() => handleSelectTab("bucket")}
            className="w-12 h-12 rounded-full bg-gradient-to-tr from-pink-400 to-rose-400 text-white border-2 border-white shadow-xl shadow-pink-500/15 hover:scale-110 active:scale-95 transition-all flex items-center justify-center text-lg"
            title="Bucket List & Deseos"
            aria-label="Bucket List & Deseos"
          >
            ✨
          </button>

          <button
            onClick={() => handleSelectTab("calendario")}
            className="w-12 h-12 rounded-full bg-gradient-to-tr from-pink-400 to-rose-400 text-white border-2 border-white shadow-xl shadow-pink-500/15 hover:scale-110 active:scale-95 transition-all flex items-center justify-center text-lg"
            title="Calendario & Fechas"
            aria-label="Calendario & Fechas"
          >
            📅
          </button>
        </div>
      )}

      <button
        onClick={handleToggle}
        className={`bg-gradient-to-tr from-pink-400 via-pink-500 to-rose-400 text-white p-3.5 rounded-full shadow-2xl shadow-pink-500/25 border-2 border-white hover:scale-110 active:scale-95 transition-all duration-200 flex items-center justify-center ${
          expanded ? "rotate-45" : ""
        }`}
        aria-label="Menú principal de opciones"
      >
        {expanded ? <X className="w-6 h-6 text-white" /> : <Heart className="w-6 h-6 fill-pink-100 text-white animate-pulse" />}
        <span className="sr-only">Abrir menú de opciones</span>
      </button>
    </div>
  );
}

export function Timeline() {
  const [local, setLocal] = useState<Memory[]>([]);
  const [adding, setAdding] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeModalTab, setActiveModalTab] = useState<"calendario" | "bucket" | "recetas" | "pelis">("calendario");
  const [allReactions, setAllReactions] = useState<ReactionRecord>({});
  const [refreshing, setRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const touchStartY = useRef(0);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 0) {
      touchStartY.current = e.touches[0].clientY;
    } else {
      touchStartY.current = 0;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartY.current <= 0) return;
    const currentY = e.touches[0].clientY;
    const distance = currentY - touchStartY.current;
    if (distance > 0 && window.scrollY <= 0) {
      setPullDistance(Math.min(distance * 0.4, 90));
    }
  };

  const handleTouchEnd = async () => {
    if (pullDistance > 45) {
      setRefreshing(true);
      if (Capacitor.isNativePlatform()) {
        Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
      }
      try {
        await Promise.all([
          fetchMemories().then((rows) => setLocal(rows.map(toMemory))),
          fetchReactions().then((res) => setAllReactions(res)),
          checkForNewMemories(),
          checkForCalendarReminders(),
        ]);
      } catch (err) {
        console.error("[Refresh] Error refreshing data:", err);
      }
      setTimeout(() => {
        setRefreshing(false);
        setPullDistance(0);
      }, 500);
    } else {
      setPullDistance(0);
      setRefreshing(false);
    }
    touchStartY.current = 0;
  };

  const handleGlobalRefresh = async () => {
    setRefreshing(true);
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
    }
    try {
      await Promise.all([
        fetchMemories().then((rows) => setLocal(rows.map(toMemory))),
        fetchReactions().then((res) => setAllReactions(res)),
        checkForNewMemories(),
        checkForCalendarReminders(),
      ]);
    } catch (err) {
      console.error("[Refresh] Error refreshing:", err);
    }
    setTimeout(() => {
      setRefreshing(false);
      setPullDistance(0);
    }, 600);
  };

  const [progress, setProgress] = useState(0);
  const [supabaseError, setSupabaseError] = useState<string>();
  const [spotifyToken, setSpotifyToken] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("spotify_access_token");
    }
    return null;
  });
  const [spotifyPlayer, setSpotifyPlayer] = useState<any>(null);
  const [spotifyDeviceId, setSpotifyDeviceId] = useState<string | null>(null);
  const [spotifyError, setSpotifyError] = useState<string | null>(null);
  const [currentTrackUri, setCurrentTrackUri] = useState<string | null>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const sdkTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetchReactions().then((res) => {
      if (!cancelled && res) {
        setAllReactions(res);
      }
    });

    const unsubscribe = subscribeToReactions(
      async () => {
        if (cancelled) return;
        const fresh = await fetchReactions();
        if (!cancelled) {
          setAllReactions(fresh);
          sendNativeNotification("❤️ ¡Nueva reacción!", "A tu pareja le encantó un recuerdo ♡");
        }
      },
      async () => {
        if (cancelled) return;
        const fresh = await fetchReactions();
        if (!cancelled) setAllReactions(fresh);
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const handleReact = async (targetId: string, emoji: string) => {
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
    await addReaction(targetId, emoji);
    const fresh = await fetchReactions();
    setAllReactions(fresh);
  };

  const handleRemoveReaction = async (targetId: string) => {
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
    await deleteReactions(targetId);
    const fresh = await fetchReactions();
    setAllReactions(fresh);
  };

  const handleRemoveEmoji = async (targetId: string, emoji: string) => {
    if (Capacitor.isNativePlatform()) {
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
    await deleteSingleReaction(targetId, emoji);
    const fresh = await fetchReactions();
    setAllReactions(fresh);
  };

  const deleteMemoryMutation = useMutation({
    mutationFn: async (id: string): Promise<string> => {
      await deleteMemory(id);
      return id;
    },
    onSuccess: (id) => {
      setLocal((prev) => prev.filter((m) => m.id !== id));
      setSupabaseError(undefined);
    },
    onError: (error) => {
      setSupabaseError(
        error instanceof Error ? error.message : "No se pudo eliminar el recuerdo.",
      );
    },
  });

  // Handle Spotify OAuth callback: exchange authorization code for access token
  useEffect(() => {
    let cancelled = false;

    const handleSpotifyCallback = async () => {
      const code = getSpotifyCodeFromUrl();
      if (!code) return;

      console.log("[Spotify] Web callback code found:", code);
      const codeVerifier = localStorage.getItem("spotify_code_verifier");
      if (!codeVerifier) {
        console.error("[Spotify] No code verifier found in localStorage.");
        setSpotifyError("No se encontró la clave de verificación de Spotify. Intenta de nuevo.");
        return;
      }

      const redirectUri = SPOTIFY_REDIRECT_URI;
      const token = await exchangeCodeForToken(code, codeVerifier, redirectUri);
      if (!cancelled && token) {
        console.log("[Spotify] Access token received via web callback.");
        setSpotifyToken(token);
        localStorage.setItem("spotify_access_token", token);
        localStorage.removeItem("spotify_code_verifier");
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (!cancelled) {
        console.error("[Spotify] Failed to exchange code for token.");
        setSpotifyError("Error al obtener el token de Spotify. Intenta de nuevo.");
      }
    };

    handleSpotifyCallback();
    return () => {
      cancelled = true;
    };
  }, []);

  // Handle Spotify OAuth deep link redirect (Android Cold & Warm launch)
  useEffect(() => {
    let handle: any = null;

    const processDeepLinkUrl = async (url: string) => {
      if (!url) return;
      console.log("[Spotify] Deep link received:", url);

      if (!url.includes("code=")) return;

      // Close InAppBrowser/CustomTab if open
      if (Capacitor.isNativePlatform()) {
        try {
          await Browser.close();
        } catch {
          // ignore if already closed
        }
      }

      let code: string | null = null;
      try {
        const urlObj = new URL(url);
        code = urlObj.searchParams.get("code");
      } catch {
        const match = url.match(/[?&]code=([^&]+)/);
        code = match ? decodeURIComponent(match[1]) : null;
      }

      if (!code) {
        console.error("[Spotify] Could not extract code from deep link URL:", url);
        return;
      }

      console.log("[Spotify] Extracted code from deep link:", code);
      const codeVerifier = localStorage.getItem("spotify_code_verifier");
      if (!codeVerifier) {
        console.error("[Spotify] No code verifier found in localStorage.");
        setSpotifyError("Error de verificación: No se encontró el verificador OAuth.");
        return;
      }

      console.log("[Spotify] Exchanging authorization code for token...");
      setSpotifyError(null);
      const token = await exchangeCodeForToken(code, codeVerifier, SPOTIFY_REDIRECT_URI);
      if (token) {
        console.log("[Spotify] Access token obtained successfully!");
        setSpotifyToken(token);
        localStorage.setItem("spotify_access_token", token);
        localStorage.removeItem("spotify_code_verifier");
      } else {
        console.error("[Spotify] Token exchange failed.");
        setSpotifyError("Error al conectar con Spotify. Por favor reintenta.");
      }
    };

    const setupDeepLinks = async () => {
      // 1. Check cold launch URL
      try {
        const launchUrl = await App.getLaunchUrl();
        if (launchUrl?.url) {
          await processDeepLinkUrl(launchUrl.url);
        }
      } catch (err) {
        console.error("[Spotify] Error getting launch URL:", err);
      }

      // 2. Listen for warm launch / running app deep link
      handle = await App.addListener("appUrlOpen", (data: any) => {
        if (data?.url) {
          processDeepLinkUrl(data.url);
        }
      });
    };

    setupDeepLinks();

    return () => {
      if (handle) {
        handle.remove();
      }
    };
  }, []);

  // Load Spotify Web Playback SDK and create player
  useEffect(() => {
    if (!spotifyToken) return;

    setSpotifyError(null);

    const script = document.createElement("script");
    script.src = SPOTIFY_SDK_URL;
    script.async = true;

    let scriptLoaded = false;

    script.onload = () => {
      scriptLoaded = true;
    };

    script.onerror = () => {
      setSpotifyError("No se pudo cargar el reproductor de Spotify. Revisa tu conexión a internet.");
      if (sdkTimeoutRef.current) clearTimeout(sdkTimeoutRef.current);
    };

    window.onSpotifyWebPlaybackSDKReady = () => {
      const player = new window.Spotify.Player({
        name: "Love Letter",
        getOAuthToken: (cb: (token: string) => void) => cb(spotifyToken),
        volume: 0.5,
      });

      player.addListener("initialization_error", ({ message }: { message: string }) => {
        console.error("Spotify initialization error:", message);
        setSpotifyError("Error al inicializar Spotify: " + message);
      });
      player.addListener("authentication_error", ({ message }: { message: string }) => {
        console.error("Spotify authentication error:", message);
        setSpotifyError("Error de autenticación. Por favor vuelve a conectar Spotify.");
        setSpotifyToken(null);
        localStorage.removeItem("spotify_access_token");
      });
      player.addListener("account_error", ({ message }: { message: string }) => {
        console.error("Spotify account error:", message);
        setSpotifyError("Se requiere una cuenta de Spotify Premium para reproducir música en la app.");
      });
      player.addListener("playback_error", ({ message }: { message: string }) => {
        console.error("Spotify playback error:", message);
      });

      player.addListener("ready", async ({ device_id }: { device_id: string }) => {
        setSpotifyPlayer(player);
        setSpotifyDeviceId(device_id);

        try {
          await fetch("https://api.spotify.com/v1/me/player", {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${spotifyToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              device_ids: [device_id],
              play: false,
            }),
          });
        } catch (err) {
          console.error("Error setting active device:", err);
        }

        if (sdkTimeoutRef.current) clearTimeout(sdkTimeoutRef.current);
        console.log("Spotify device ready:", device_id);
      });

      player.addListener("not_ready", ({ device_id }: { device_id: string }) => {
        console.log("Spotify device not ready:", device_id);
      });

      player.connect();
    };

    document.head.appendChild(script);

    // Timeout: if Spotify isn't ready in 10s, show an error
    sdkTimeoutRef.current = setTimeout(() => {
      if (!spotifyDeviceId && !scriptLoaded) {
        setSpotifyError("El reproductor de Spotify tardó demasiado en cargar. Intenta de nuevo.");
      } else if (!spotifyDeviceId) {
        setSpotifyError("Spotify no respondió. Intenta conectar de nuevo.");
      }
    }, 10000);

    return () => {
      if (sdkTimeoutRef.current) clearTimeout(sdkTimeoutRef.current);
      if (spotifyPlayer) {
        spotifyPlayer.disconnect();
      }
    };
  }, [spotifyToken]);

  const togglePlay = async (trackUri: string | null, musicUrl?: string) => {
    if (!trackUri) return;

    // If Spotify Web Playback SDK is connected and has device_id, try Web Playback API
    if (spotifyToken && spotifyDeviceId) {
      if (currentTrackUri === trackUri) {
        try {
          const res = await fetch(`https://api.spotify.com/v1/me/player/pause?device_id=${encodeURIComponent(spotifyDeviceId)}`, {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${spotifyToken}`,
            },
          });
          if (res.status === 401) {
            setSpotifyToken(null);
            localStorage.removeItem("spotify_access_token");
            setSpotifyError("Sesión de Spotify expirada. Reconecta tu cuenta.");
            return;
          }
          setCurrentTrackUri(null);
        } catch (error) {
          console.error("Spotify pause error:", error);
        }
      } else {
        try {
          setCurrentTrackUri(trackUri);
          const res = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(spotifyDeviceId)}`, {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${spotifyToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ uris: [trackUri] }),
          });
          if (res.status === 401) {
            setSpotifyToken(null);
            localStorage.removeItem("spotify_access_token");
            setSpotifyError("Sesión de Spotify expirada. Reconecta tu cuenta.");
          }
        } catch (error) {
          console.error("Spotify play error:", error);
        }
      }
    }
  };

  // Helper function to send Android native notifications
  const sendNativeNotification = async (title: string, body?: string) => {
    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display !== "granted") {
          await LocalNotifications.requestPermissions();
        }
        await LocalNotifications.schedule({
          notifications: [
            {
              title,
              body: body || "Entra a la app para ver el nuevo recuerdo ♡",
              id: Math.floor(Math.random() * 100000),
              schedule: { at: new Date(Date.now() + 200) },
            },
          ],
        });
      } catch (err) {
        console.error("[Notifications] Error triggering notification:", err);
      }
    }
  };

  // Helper to check for new memories and trigger notifications
  const checkForNewMemories = async () => {
    try {
      const rows = await fetchMemories();
      const freshMemories = rows.map(toMemory);
      setLocal((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const newlyAdded = freshMemories.filter((m) => !existingIds.has(m.id));
        if (newlyAdded.length > 0) {
          newlyAdded.forEach((m) => {
            sendNativeNotification("❤️ ¡Nuevo recuerdo añadido!", `"${m.title}"`);
          });
          return freshMemories;
        }
        return prev;
      });
    } catch (err) {
      console.error("[Sync] Error checking for new memories:", err);
    }
  };

  const checkForCalendarReminders = async () => {
    if (!Capacitor.isNativePlatform()) return;

    let dates = readLocalCalendarDates();
    try {
      const sharedDates = await fetchSpecialDates();
      const sharedItems: CustomDateItem[] = sharedDates.map((date) => ({
        id: date.id,
        date: date.date,
        title: date.title,
        ...(date.time ? { time: date.time } : {}),
      }));
      dates = [...sharedItems, ...dates];
    } catch (error) {
      console.error("[Reminder] Could not load shared calendar dates:", error);
    }

    const uniqueDates = new Map<string, CustomDateItem>();
    for (const date of dates) {
      const eventKey = `${date.date}|${date.title}|${date.time ?? "20:00"}`;
      if (!uniqueDates.has(eventKey)) uniqueDates.set(eventKey, date);
    }
    const isAndroid = Capacitor.getPlatform() === "android";
    const workerSyncQueued = isAndroid
      ? await requestAndroidCalendarReminderSync()
      : false;
    const datesToSchedule = [...uniqueDates.values()].filter(
      (date) => !isAndroid || !workerSyncQueued || date.id.startsWith("local-"),
    );
    await Promise.all(datesToSchedule.map(scheduleReminderNotification));
  };

  // Request notification permissions on Android startup
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      void ensureLocalNotificationPermission().catch((error) => {
        console.error("[Reminder] Could not request notification permission:", error);
      });
    }
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = subscribeToSpecialDates(
        (date) => {
          void scheduleReminderNotification({
            id: date.id,
            date: date.date,
            title: date.title,
            ...(date.time ? { time: date.time } : {}),
          });
        },
        (id) => {
          void cancelReminderNotification(id);
        },
      );
    } catch (error) {
      console.error("[Reminder] Could not subscribe to shared calendar dates:", error);
    }

    void checkForCalendarReminders();
    return () => unsubscribe?.();
  }, []);

  // Sync automatically when app returns to foreground/resumes
  useEffect(() => {
    let handle: any = null;
    const setupAppStateListener = async () => {
      handle = await App.addListener("appStateChange", (state: any) => {
        if (state.isActive) {
          console.log("[Sync] App resumed - checking for new memories...");
          checkForNewMemories();
          checkForCalendarReminders();
        }
      });
    };
    setupAppStateListener();
    return () => {
      if (handle) handle.remove();
    };
  }, []);

  // Fetch memories, 10s auto-poll fallback, & subscribe to real-time additions
  useEffect(() => {
    let cancelled = false;

    // Initial fetch
    fetchMemories()
      .then((rows) => {
        if (!cancelled) setLocal(rows.map(toMemory));
      })
      .catch((error) => {
        if (!cancelled) {
          setSupabaseError(
            error instanceof Error ? error.message : "No se pudieron cargar los recuerdos.",
          );
        }
      });

    // 10-second automatic background poll
    const interval = setInterval(() => {
      if (!cancelled) {
        checkForNewMemories();
      }
    }, 10000);

    // Supabase Realtime WebSocket subscription
    const unsubscribe = subscribeToNewMemories((newRow) => {
      if (cancelled) return;
      const newMem = toMemory(newRow);
      setLocal((prev) => {
        if (prev.some((m) => m.id === newMem.id)) return prev;
        sendNativeNotification("❤️ ¡Nuevo recuerdo añadido!", `"${newMem.title}"`);
        return [...prev, newMem];
      });
    });

    return () => {
      cancelled = true;
      clearInterval(interval);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const el = lineRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const p = (window.innerHeight * 0.6 - r.top) / r.height;
      setProgress(Math.max(0, Math.min(1, p)));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const localIds = new Set(local.map((m) => m.id));
  const all = sortMemories([...baseMemories, ...local]);
  const years = [...new Set(all.map((m) => m.date.slice(0, 4)))];
  let index = 0;

  return (
    <section
      className="story"
      aria-labelledby="story-title"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <PullToRefreshIndicator refreshing={refreshing} pullDistance={pullDistance} />
      <div className="eyebrow">el siguiente capítulo</div>
      <h2 id="story-title" className="story-title">
        Nuestra Historia
      </h2>
      <p className="script story-sub">cada recuerdo, una página de nosotros</p>
      <div className="timeline" ref={lineRef}>
        <div className="timeline-line" aria-hidden="true">
          <div className="timeline-fill" style={{ transform: `scaleY(${progress})` }} />
        </div>
        {years.map((year) => (
          <div className="year-group" key={year}>
            <div className="year-marker">
              <span>{year}</span>
            </div>
            {all
              .filter((m) => m.date.startsWith(year))
              .map((m) => (
                <MemoryCard
                  key={m.id}
                  memory={m}
                  side={index++ % 2 === 0 ? "left" : "right"}
                  onDelete={
                    localIds.has(m.id)
                      ? () => deleteMemoryMutation.mutate(m.id)
                      : undefined
                  }
                  onPlayMusic={
                    m.music_url
                      ? (uri, url) => togglePlay(uri, url ?? m.music_url)
                      : undefined
                  }
                  isPlaying={currentTrackUri === trackUriFromMemory(m.music_url)}
                  reactions={allReactions[m.id]}
                  onReact={handleReact}
                  onRemoveReaction={handleRemoveReaction}
                  onRemoveEmoji={handleRemoveEmoji}
                />
              ))}
          </div>
        ))}
        <div className="timeline-end" aria-hidden="true">
          ♡
        </div>
      </div>
      <p className="story-continues script">y lo mejor está por venir...</p>
      {supabaseError && (
        <p className="memory-form-error" role="alert">
          {supabaseError}
        </p>
      )}
      <div className="add-memory">
        {adding ? (
          <AddMemory
            memories={local}
            onClose={() => setAdding(false)}
            onSave={(nextMemories) => {
              setLocal(nextMemories);
              setSupabaseError(undefined);
              setAdding(false);
            }}
          />
        ) : (
          <Button variant="ghost" className="note-button" onClick={() => setAdding(true)}>
            <Plus /> Añadir un recuerdo
          </Button>
        )}
        <Button variant="outline" className="note-button" onClick={() => exportPhotobook(all)}>
          Exportar photobook
        </Button>
      </div>

      {!spotifyToken && (
        <div className="spotify-connect-section">
          <Button
            variant="outline"
            onClick={async () => {
              try {
                setSpotifyError(null);
                const codeVerifier = generateCodeVerifier();
                localStorage.setItem("spotify_code_verifier", codeVerifier);
                const codeChallenge = await generateCodeChallenge(codeVerifier);
                const authUrl = getSpotifyAuthUrl(SPOTIFY_REDIRECT_URI, codeChallenge);
                console.log("[Spotify] Opening Auth URL:", authUrl);
                if (Capacitor.isNativePlatform()) {
                  await Browser.open({ url: authUrl });
                } else {
                  window.location.href = authUrl;
                }
              } catch (err) {
                console.error("[Spotify] Error initiating Spotify connect:", err);
                setSpotifyError("Error al abrir Spotify. Intenta de nuevo.");
              }
            }}
            className="spotify-connect-btn"
          >
            <Music2 size={18} />
            Conectar a Spotify
          </Button>
          <p className="spotify-connect-hint">
            Necesario para reproducir música desde los recuerdos.
          </p>
        </div>
      )}

      {spotifyError && (
        <div className="spotify-connect-section">
          <p className="spotify-connect-hint spotify-error-hint">
            {spotifyError}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setSpotifyError(null);
              setSpotifyToken(null);
              localStorage.removeItem("spotify_access_token");
              localStorage.removeItem("spotify_code_verifier");
            }}
            className="spotify-connect-btn"
          >
            <Music2 size={18} />
            Reintentar conexión
          </Button>
        </div>
      )}

      {!spotifyError && spotifyToken && !spotifyDeviceId && (
        <p className="spotify-connecting">Conectando a Spotify…</p>
      )}

      {spotifyDeviceId && (
        <div className="spotify-ready">
          <span className="spotify-dot" aria-hidden="true">●</span>
          <span className="spotify-ready-text">Spotify conectado</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSpotifyToken(null);
              setSpotifyDeviceId(null);
              localStorage.removeItem("spotify_access_token");
              if (spotifyPlayer) {
                spotifyPlayer.disconnect();
              }
            }}
            className="spotify-disconnect-btn text-xs ml-2 opacity-70 hover:opacity-100"
          >
            Desconectar
          </Button>
        </div>
      )}

      <FloatingSpeedDialMenu
        onOpenTab={(tab) => {
          setActiveModalTab(tab);
          setIsModalOpen(true);
        }}
        onRefresh={handleGlobalRefresh}
      />
      <LoveModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        memories={all}
        activeTab={activeModalTab}
        onTabChange={(tab) => setActiveModalTab(tab)}
      />

    </section>
  );
}
