import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Fila de un recuerdo tal como se guarda en Supabase.
 */
export type MemoryRow = {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  description: string;
  image_url?: string | null;
  music_url?: string | null;
  created_at: string;
};

/**
 * Datos necesarios para insertar un nuevo recuerdo.
 */
export type MemoryInsert = {
  title: string;
  date: string;
  description: string;
  image_url?: string | null;
  music_url?: string | null;
};

const DEFAULT_SUPABASE_URL = "https://hffzasmetykuwaxbimlj.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhmZnphc21ldHlrdXdheGJpbWxqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1MDg3MzYsImV4cCI6MjEwODA4NDczNn0.zoSP5AaKsyivY4IMWxlrNAsZTZxzR2Bslp4WaLa4KpY";

let client: SupabaseClient | null = null;

/**
 * Devuelve (y crea si es necesario) el cliente de Supabase.
 * Lee las variables de entorno en tiempo de llamada para no fallar al importar
 * el módulo si aún no se han configurado.
 */
function getClient(): SupabaseClient {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Faltan las variables de entorno de Supabase. Agrega VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY a tu archivo .env (copia de .env.example).",
    );
  }
  client = createClient(url, anonKey);
  return client;
}

/**
 * Inserta un recuerdo en la tabla `memories` de Supabase.
 * Recibe la descripción y la URL de la foto (obtenida previamente de Cloudinary).
 */
export async function insertMemory(memory: MemoryInsert): Promise<MemoryRow> {
  const { data, error } = await getClient()
    .from("memories")
    .insert(memory)
    .select()
    .single();

  if (error) {
    throw new Error(
      error.message ?? "No se pudo insertar el recuerdo en Supabase.",
    );
  }
  if (!data) {
    throw new Error("Supabase no devolvió el recuerdo insertado.");
  }
  return data as MemoryRow;
}

/**
 * Carga los recuerdos guardados en Supabase, ordenados por fecha.
 */
export async function fetchMemories(): Promise<MemoryRow[]> {
  const { data, error } = await getClient()
    .from("memories")
    .select("*")
    .order("date", { ascending: true });

  if (error) {
    throw new Error(
      error.message ?? "No se pudieron cargar los recuerdos de Supabase.",
    );
  }
  return (data ?? []) as MemoryRow[];
}

/**
 * Elimina un recuerdo de Supabase por su id.
 */
export async function deleteMemory(id: string): Promise<void> {
  const { error } = await getClient().from("memories").delete().eq("id", id);
  if (error) {
    throw new Error(error.message ?? "No se pudo eliminar el recuerdo de Supabase.");
  }
}

/**
 * Se suscribe a cambios en tiempo real en la tabla `memories` de Supabase.
 * Cuando alguien inserta un nuevo recuerdo, ejecuta el callback en tiempo real.
 */
export function subscribeToNewMemories(onNewMemory: (memory: MemoryRow) => void) {
  const c = getClient();
  const channel = c
    .channel("realtime_memories")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "memories" },
      (payload) => {
        if (payload.new) {
          onNewMemory(payload.new as MemoryRow);
        }
      }
    )
    .subscribe();

  return () => {
    c.removeChannel(channel);
  };
}

/**
 * Fila de una fecha especial / recordatorio sincronizado en Supabase.
 */
export type SpecialDateRow = {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  time?: string | null; // HH:mm
  created_at?: string;
};

export type SpecialDateInsert = {
  date: string; // YYYY-MM-DD
  title: string;
  time?: string | null;
};

export async function fetchSpecialDates(): Promise<SpecialDateRow[]> {
  const { data, error } = await getClient()
    .from("special_dates")
    .select("*")
    .order("date", { ascending: true });

  if (error) {
    throw new Error(`No se pudieron cargar las citas compartidas: ${error.message}`);
  }
  if (!data) {
    throw new Error("Supabase no devolvió las citas compartidas.");
  }
  return data as SpecialDateRow[];
}

export async function insertSpecialDate(item: SpecialDateInsert): Promise<SpecialDateRow> {
  const { data, error } = await getClient()
    .from("special_dates")
    .insert({
      date: item.date,
      title: item.title,
      time: item.time ?? "20:00",
    })
    .select()
    .single();

  if (error) {
    throw new Error(`No se pudo guardar la cita compartida: ${error.message}`);
  }
  if (!data) {
    throw new Error("Supabase no devolvió la cita guardada.");
  }
  return data as SpecialDateRow;
}

export async function deleteSpecialDate(id: string): Promise<void> {
  const { error } = await getClient().from("special_dates").delete().eq("id", id);
  if (error) {
    throw new Error(`No se pudo borrar la cita compartida: ${error.message}`);
  }
}

let specialDateChannelSequence = 0;

export function subscribeToSpecialDates(
  onNewDate: (date: SpecialDateRow) => void,
  onDeletedDate?: (id: string) => void,
) {
  const c = getClient();
  const channel = c
    .channel(`realtime_special_dates_${specialDateChannelSequence++}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "special_dates" },
      (payload) => {
        if (payload.new) {
          onNewDate(payload.new as SpecialDateRow);
        }
      }
    )
    .on(
      "postgres_changes",
      { event: "DELETE", schema: "public", table: "special_dates" },
      (payload) => {
        const id = payload.old?.["id"];
        if (typeof id === "string") {
          onDeletedDate?.(id);
        }
      },
    )
    .subscribe();

  return () => {
    c.removeChannel(channel);
  };
}

export type ReactionRecord = Record<string, Record<string, number>>; // memoryId -> { "❤️": 2, "🥰": 1 }

export async function fetchReactions(): Promise<ReactionRecord> {
  try {
    const { data, error } = await getClient()
      .from("memory_reactions")
      .select("*");

    if (!error && data) {
      const result: ReactionRecord = {};
      for (const row of data) {
        const memId = row.memory_id;
        const emoji = row.emoji;
        if (!result[memId]) result[memId] = {};
        result[memId][emoji] = (result[memId][emoji] || 0) + 1;
      }
      return result;
    }
  } catch {
    // ignore
  }

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("all_love_reactions");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  }
  return {};
}

export async function addReaction(memoryId: string, emoji: string): Promise<void> {
  try {
    await getClient().from("memory_reactions").insert({
      memory_id: memoryId,
      emoji: emoji,
    });
  } catch {
    // ignore
  }

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("all_love_reactions");
      const all: ReactionRecord = saved ? JSON.parse(saved) : {};
      if (!all[memoryId]) all[memoryId] = {};
      all[memoryId][emoji] = (all[memoryId][emoji] || 0) + 1;
      localStorage.setItem("all_love_reactions", JSON.stringify(all));
    } catch {
      // ignore
    }
  }
}

export async function deleteReactions(memoryId: string): Promise<void> {
  const { data, error } = await getClient()
    .from("memory_reactions")
    .delete()
    .eq("memory_id", memoryId)
    .select();

  if (error) {
    console.error("[Supabase] ERROR deleting reactions:", error.message, error.details, error.hint);
  } else {
    console.log("[Supabase] DELETED reactions successfully. Rows deleted:", data);
  }

  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(`love_react_${memoryId}`);
      const saved = localStorage.getItem("all_love_reactions");
      if (saved) {
        const all: ReactionRecord = JSON.parse(saved);
        delete all[memoryId];
        localStorage.setItem("all_love_reactions", JSON.stringify(all));
      }
    } catch {}
  }
}

export async function deleteSingleReaction(memoryId: string, emoji: string): Promise<void> {
  const { error } = await getClient()
    .from("memory_reactions")
    .delete()
    .eq("memory_id", memoryId)
    .eq("emoji", emoji);

  if (error) {
    console.error("[Supabase] ERROR deleting single reaction:", error.message, error.details, error.hint);
  } else {
    console.log("[Supabase] DELETED single reaction successfully:", memoryId, emoji);
  }
}

let reactionChannelSequence = 0;

export function subscribeToReactions(
  onNewReaction: (memoryId: string, emoji: string) => void,
  onDeletedReactions?: (memoryId: string) => void,
) {
  const c = getClient();
  const channel = c
    .channel(`realtime_reactions_${reactionChannelSequence++}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "memory_reactions" },
      (payload) => {
        if (payload.new && payload.new.memory_id && payload.new.emoji) {
          onNewReaction(payload.new.memory_id, payload.new.emoji);
        }
      }
    )
    .on(
      "postgres_changes",
      { event: "DELETE", schema: "public", table: "memory_reactions" },
      (payload) => {
        const memId = payload.old?.["memory_id"];
        if (typeof memId === "string") {
          onDeletedReactions?.(memId);
        }
      }
    )
    .subscribe();

  return () => {
    c.removeChannel(channel);
  };
}

// ── Bucket List ──
export type BucketRow = {
  id: string;
  title: string;
  category: string;
  done: boolean;
  created_at?: string;
};

export async function fetchBucketList(): Promise<BucketRow[]> {
  try {
    const { data, error } = await getClient()
      .from("bucket_list")
      .select("*")
      .order("created_at", { ascending: true });

    if (!error && data && data.length > 0) {
      return data as BucketRow[];
    }
  } catch {}

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("love_bucket_list");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function insertBucketItem(title: string, category: string): Promise<BucketRow> {
  const localRow: BucketRow = {
    id: Date.now().toString(),
    title,
    category,
    done: false,
  };

  try {
    const { data, error } = await getClient()
      .from("bucket_list")
      .insert({ title, category, done: false })
      .select()
      .single();

    if (!error && data) {
      return data as BucketRow;
    }
  } catch {}

  return localRow;
}

export async function toggleBucketItem(id: string, done: boolean): Promise<void> {
  try {
    await getClient().from("bucket_list").update({ done }).eq("id", id);
  } catch {}
}

export async function deleteBucketItem(id: string): Promise<void> {
  try {
    await getClient().from("bucket_list").delete().eq("id", id);
  } catch {}
}

let bucketChannelSeq = 0;
export function subscribeToBucketList(
  onNewItem: (item: BucketRow) => void,
  onUpdatedItem: (item: BucketRow) => void,
  onDeletedItem: (id: string) => void,
) {
  const c = getClient();
  const channel = c
    .channel(`realtime_bucket_${bucketChannelSeq++}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "bucket_list" }, (payload) => {
      if (payload.new) onNewItem(payload.new as BucketRow);
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "bucket_list" }, (payload) => {
      if (payload.new) onUpdatedItem(payload.new as BucketRow);
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "bucket_list" }, (payload) => {
      const oldId = payload.old?.["id"];
      if (typeof oldId === "string") onDeletedItem(oldId);
    })
    .subscribe();

  return () => { c.removeChannel(channel); };
}

// ── Recipes ──
export type RecipeRow = {
  id: string;
  name: string;
  category: string;
  notes?: string | null;
  created_at?: string;
};

export async function fetchRecipes(): Promise<RecipeRow[]> {
  try {
    const { data, error } = await getClient()
      .from("recipes")
      .select("*")
      .order("created_at", { ascending: true });

    if (!error && data && data.length > 0) return data as RecipeRow[];
  } catch {}

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("love_recipes");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  }
  return [];
}

export async function insertRecipe(name: string, category: string, notes?: string): Promise<RecipeRow> {
  const localRow: RecipeRow = {
    id: Date.now().toString(),
    name,
    category,
    notes,
  };

  try {
    const { data, error } = await getClient()
      .from("recipes")
      .insert({ name, category, notes })
      .select()
      .single();

    if (!error && data) return data as RecipeRow;
  } catch {}

  return localRow;
}

export async function deleteRecipe(id: string): Promise<void> {
  try {
    await getClient().from("recipes").delete().eq("id", id);
  } catch {}
}

let recipeChannelSeq = 0;
export function subscribeToRecipes(
  onNewRecipe: (item: RecipeRow) => void,
  onDeletedRecipe: (id: string) => void,
) {
  const c = getClient();
  const channel = c
    .channel(`realtime_recipes_${recipeChannelSeq++}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "recipes" }, (payload) => {
      if (payload.new) onNewRecipe(payload.new as RecipeRow);
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "recipes" }, (payload) => {
      const oldId = payload.old?.["id"];
      if (typeof oldId === "string") onDeletedRecipe(oldId);
    })
    .subscribe();

  return () => { c.removeChannel(channel); };
}

// ── Watchlist ──
export type WatchRow = {
  id: string;
  title: string;
  watched: boolean;
  rating?: number | null;
  created_at?: string;
};

export async function fetchWatchlist(): Promise<WatchRow[]> {
  try {
    const { data, error } = await getClient()
      .from("watchlist")
      .select("*")
      .order("created_at", { ascending: true });

    if (!error && data && data.length > 0) return data as WatchRow[];
  } catch {}

  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("love_watchlist");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  }
  return [];
}

export async function insertWatchItem(title: string): Promise<WatchRow> {
  const localRow: WatchRow = {
    id: Date.now().toString(),
    title,
    watched: false,
  };

  try {
    const { data, error } = await getClient()
      .from("watchlist")
      .insert({ title, watched: false })
      .select()
      .single();

    if (!error && data) return data as WatchRow;
  } catch {}

  return localRow;
}

export async function updateWatchItem(id: string, watched: boolean, rating?: number): Promise<void> {
  try {
    await getClient().from("watchlist").update({ watched, rating: rating ?? null }).eq("id", id);
  } catch {}
}

export async function deleteWatchItem(id: string): Promise<void> {
  try {
    await getClient().from("watchlist").delete().eq("id", id);
  } catch {}
}

let watchChannelSeq = 0;
export function subscribeToWatchlist(
  onNewItem: (item: WatchRow) => void,
  onUpdatedItem: (item: WatchRow) => void,
  onDeletedItem: (id: string) => void,
) {
  const c = getClient();
  const channel = c
    .channel(`realtime_watchlist_${watchChannelSeq++}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "watchlist" }, (payload) => {
      if (payload.new) onNewItem(payload.new as WatchRow);
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "watchlist" }, (payload) => {
      if (payload.new) onUpdatedItem(payload.new as WatchRow);
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "watchlist" }, (payload) => {
      const oldId = payload.old?.["id"];
      if (typeof oldId === "string") onDeletedItem(oldId);
    })
    .subscribe();

  return () => { c.removeChannel(channel); };
}
