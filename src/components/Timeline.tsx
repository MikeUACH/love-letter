import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { App } from "@capacitor/app";
import { Camera, Music2, Pause, Play, Plus, X, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  type MemoryRow,
} from "@/lib/supabase";

// ── Spotify (Web Playback SDK) ──
const SPOTIFY_CLIENT_ID = "90c592f4b2024fd8b07413b63a277bfb";
const SPOTIFY_SCOPES = "streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing";
const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token";
const SPOTIFY_SDK_URL = "https://sdk.scdn.co/spotify-player.js";
const SPOTIFY_REDIRECT_URI = "com.miguel.loveletter://callback";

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
  trackUri,
  trackInfo,
  isPlaying,
  onTogglePlay,
}: {
  trackUri: string | null;
  trackInfo: { title: string; artist: string } | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
}) {
  const displayTitle = trackInfo?.title || trackInfo?.artist || "Spotify";
  return (
    <div className="memory-song-row">
      <span className="memory-song-info">
        <span className="memory-song-note">♪</span>
        {trackInfo ? `${trackInfo.artist} – ${trackInfo.title}` : "Spotify"}
      </span>
      <Button
        variant="ghost"
        className="memory-music"
        aria-label={isPlaying ? "Pausar música" : "Reproducir música"}
        onClick={onTogglePlay}
        disabled={!trackUri}
      >
        {isPlaying ? <Pause size={14} /> : <Play size={14} />}
      </Button>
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
}: {
  memory: Memory;
  side: "left" | "right";
  onDelete?: (() => void) | undefined;
  onPlayMusic?: ((trackUri: string | null) => void) | undefined;
  trackInfo?: { title: string; artist: string } | null;
  isPlaying?: boolean;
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
            trackUri={trackUriFromMemory(memory.music_url!)}
            trackInfo={trackInfo ?? resolvedTrackInfo}
            isPlaying={isPlaying === true}
            onTogglePlay={() => onPlayMusic(trackUriFromMemory(memory.music_url!))}
          />
        )}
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

export function Timeline() {
  const [local, setLocal] = useState<Memory[]>([]);
  const [adding, setAdding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [supabaseError, setSupabaseError] = useState<string>();
  const [spotifyToken, setSpotifyToken] = useState<string | null>(null);
  const [spotifyPlayer, setSpotifyPlayer] = useState<any>(null);
  const [spotifyDeviceId, setSpotifyDeviceId] = useState<string | null>(null);
  const [spotifyError, setSpotifyError] = useState<string | null>(null);
  const [currentTrackUri, setCurrentTrackUri] = useState<string | null>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const sdkTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

      const codeVerifier = sessionStorage.getItem("spotify_code_verifier");
      if (!codeVerifier) {
        console.error("No code verifier found in sessionStorage.");
        return;
      }

      const redirectUri = SPOTIFY_REDIRECT_URI;
      const token = await exchangeCodeForToken(code, codeVerifier, redirectUri);
      if (!cancelled && token) {
        setSpotifyToken(token);
        sessionStorage.removeItem("spotify_code_verifier");
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    };

    handleSpotifyCallback();
    return () => {
      cancelled = true;
    };
  }, []);

  // Handle Spotify OAuth deep link redirect (Android)
  useEffect(() => {
    const sub = App.addListener("appUrlOpen", (data: any) => {
      const url = data.url;
      if (!url) return;

      // Parse the authorization code from the deep link URL
      const urlObj = new URL(url);
      const code = urlObj.searchParams.get("code");

      if (!code) return;

      const codeVerifier = sessionStorage.getItem("spotify_code_verifier");
      if (!codeVerifier) {
        console.error("No code verifier found in sessionStorage.");
        return;
      }

      exchangeCodeForToken(code, codeVerifier, SPOTIFY_REDIRECT_URI).then((token) => {
        if (token) {
          setSpotifyToken(token);
          sessionStorage.removeItem("spotify_code_verifier");
        }
      });
    });

    return () => sub.remove();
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
        setSpotifyError("Error de autenticación de Spotify.");
      });
      player.addListener("account_error", ({ message }: { message: string }) => {
        console.error("Spotify account error:", message);
        setSpotifyError("Error de cuenta de Spotify.");
      });
      player.addListener("playback_error", ({ message }: { message: string }) => {
        console.error("Spotify playback error:", message);
      });

      player.addListener("ready", async ({ device_id }: {device_id: string}) => {
        setSpotifyPlayer(player);
        setSpotifyDeviceId(device_id);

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
        if (sdkTimeoutRef.current) clearTimeout(sdkTimeoutRef.current);

        console.log("Spotify device ready:", device_id);
      });
      /*
      player.addListener("ready", ({ device_id }: { device_id: string }) => {
        setSpotifyPlayer(player);
        setSpotifyDeviceId(device_id);
        setSpotifyError(null);
        if (sdkTimeoutRef.current) clearTimeout(sdkTimeoutRef.current);
        
      });
      */
      player.addListener("not_ready", ({ device_id }: { device_id: string }) => {
        console.log("Spotify device not ready:", device_id);
      });

      player.addListener("account_error", (e: any) => {
        console.error("ACCOUNT", e);
      });

      player.addListener("authentication_error", (e: any) => {
        console.error("AUTH", e);
      });

      player.addListener("playback_error", (e: any) => {
        console.error("PLAYBACK", e);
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

  const togglePlay = async (trackUri: string | null) => {
    if (!trackUri || !spotifyToken || !spotifyDeviceId) return;

    // If the same track is already playing, pause it; otherwise play it
    if (currentTrackUri === trackUri) {
      try {
        await fetch(`https://api.spotify.com/v1/me/player/pause?device_id=${encodeURIComponent(spotifyDeviceId)}`, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${spotifyToken}`,
          },
        });
        setCurrentTrackUri(null);
      } catch (error) {
        console.error("Spotify pause error:", error);
      }
    } else {
      try {
        setCurrentTrackUri(trackUri);
        await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(spotifyDeviceId)}`, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${spotifyToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ uris: [trackUri] }),
        });
      } catch (error) {
        console.error("Spotify play error:", error);
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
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
    return () => {
      cancelled = true;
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
    <section className="story" aria-labelledby="story-title">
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
                      ? () => togglePlay(trackUriFromMemory(m.music_url))
                      : undefined
                  }
                  isPlaying={currentTrackUri === trackUriFromMemory(m.music_url)}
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
              const codeVerifier = generateCodeVerifier();
              sessionStorage.setItem("spotify_code_verifier", codeVerifier);
              const codeChallenge = await generateCodeChallenge(codeVerifier);
              window.location.href = getSpotifyAuthUrl(SPOTIFY_REDIRECT_URI, codeChallenge);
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
              window.location.reload();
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
        </div>
      )}

    </section>
  );
}
