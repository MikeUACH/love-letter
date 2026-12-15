-- Ejecuta este SQL en el Editor SQL de tu proyecto de Supabase.
-- Crea la tabla `memories` y habilita Row Level Security (RLS) para que
-- cualquiera pueda leer y escribir (adecuado para esta carta sin autenticación).

create table if not exists memories (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  date date not null,
  description text not null default '',
  image_url text,
  music_url text,
  created_at timestamptz not null default now()
);

-- Índice para ordenar eficientemente por fecha
create index if not exists memories_date_idx on memories (date asc);

-- Habilitar RLS
alter table memories enable row level security;

drop policy if exists memories_select_public on memories;
drop policy if exists memories_insert_public on memories;
drop policy if exists memories_update_public on memories;
drop policy if exists memories_delete_public on memories;

-- Política de lectura pública
create policy "memories_select_public"
  on memories for select
  using (true);

-- Política de inserción pública
create policy "memories_insert_public"
  on memories for insert
  with check (true);

-- Política de actualización pública
create policy "memories_update_public"
  on memories for update
  using (true)
  with check (true);

-- Política de eliminación pública
create policy "memories_delete_public"
  on memories for delete
  using (true);

-- Comentarios de columnas
comment on table memories is 'Recuerdos de la historia de amor (carta para Kenthia).';
comment on column memories.title is 'Título del recuerdo.';
comment on column memories.date is 'Fecha del recuerdo (YYYY-MM-DD).';
comment on column memories.description is 'Descripción del recuerdo.';
comment on column memories.image_url is 'URL de la foto (subida a Cloudinary).';
comment on column memories.music_url is 'URL de Spotify del recuerdo (se reproduce en la app).';

-- Fechas y citas compartidas entre dispositivos.
create table if not exists public.special_dates (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  title text not null,
  time text not null default '20:00',
  created_at timestamptz not null default now()
);

create index if not exists special_dates_date_idx on public.special_dates (date asc);

alter table public.special_dates enable row level security;
grant select, insert, delete on public.special_dates to anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'special_dates'
      and policyname = 'special_dates_select_public'
  ) then
    execute 'create policy special_dates_select_public on public.special_dates for select using (true)';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'special_dates'
      and policyname = 'special_dates_insert_public'
  ) then
    execute 'create policy special_dates_insert_public on public.special_dates for insert with check (true)';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'special_dates'
      and policyname = 'special_dates_delete_public'
  ) then
    execute 'create policy special_dates_delete_public on public.special_dates for delete using (true)';
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'special_dates'
  ) then
    alter publication supabase_realtime add table public.special_dates;
  end if;
end
$$;

-- Tabla para reacciones con emojis en tiempo real (estilo WhatsApp)
create table if not exists public.memory_reactions (
  id uuid primary key default gen_random_uuid(),
  memory_id text not null,
  emoji text not null,
  created_at timestamptz not null default now()
);

create index if not exists memory_reactions_memory_id_idx on public.memory_reactions (memory_id);

alter table public.memory_reactions enable row level security;
grant all on public.memory_reactions to anon, authenticated;

drop policy if exists "memory_reactions_select_public" on public.memory_reactions;
create policy "memory_reactions_select_public"
  on public.memory_reactions for select
  using (true);

drop policy if exists "memory_reactions_insert_public" on public.memory_reactions;
create policy "memory_reactions_insert_public"
  on public.memory_reactions for insert
  with check (true);

drop policy if exists "memory_reactions_delete_public" on public.memory_reactions;
create policy "memory_reactions_delete_public"
  on public.memory_reactions for delete
  using (true);

-- Tabla para Bucket List & Deseos
create table if not exists public.bucket_list (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'citas',
  done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.bucket_list enable row level security;
grant select, insert, update, delete on public.bucket_list to anon, authenticated;

-- Tabla para Recetas Favoritas
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'cenas',
  notes text,
  created_at timestamptz not null default now()
);
alter table public.recipes enable row level security;
grant select, insert, update, delete on public.recipes to anon, authenticated;

-- Tabla para Lista de Pelis & Series
create table if not exists public.watchlist (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  watched boolean not null default false,
  rating integer,
  created_at timestamptz not null default now()
);
alter table public.watchlist enable row level security;
grant select, insert, update, delete on public.watchlist to anon, authenticated;

-- Habilitar Políticas públicas y Realtime
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'bucket_list' and policyname = 'bucket_list_public') then
    create policy bucket_list_public on public.bucket_list for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'bucket_list') then
    alter publication supabase_realtime add table public.bucket_list;
  end if;

  if not exists (select 1 from pg_policies where tablename = 'recipes' and policyname = 'recipes_public') then
    create policy recipes_public on public.recipes for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'recipes') then
    alter publication supabase_realtime add table public.recipes;
  end if;

  if not exists (select 1 from pg_policies where tablename = 'watchlist' and policyname = 'watchlist_public') then
    create policy watchlist_public on public.watchlist for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'watchlist') then
    alter publication supabase_realtime add table public.watchlist;
  end if;
end
$$;
