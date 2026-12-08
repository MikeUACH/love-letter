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
