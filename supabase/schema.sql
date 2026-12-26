-- Si può rieseguire: non cancella dati.
create table if not exists public.tavoli (
  id uuid primary key default gen_random_uuid(),
  versione int not null default 0,
  stato jsonb not null check (octet_length(stato::text) < 65536),
  aggiornato timestamptz not null default now()
);

-- nessuna policy: la tabella si usa solo dalle funzioni qui sotto
alter table public.tavoli enable row level security;
revoke all on public.tavoli from anon, authenticated;

create or replace function public.crea_tavolo(p_stato jsonb) returns uuid
language sql security definer set search_path = '' as $$
  insert into public.tavoli (stato) values (p_stato) returning id;
$$;

create or replace function public.leggi_tavolo(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('versione', versione, 'stato', stato) from public.tavoli where id = p_id;
$$;

-- null se la versione non coincide: qualcun altro ha salvato prima
create or replace function public.aggiorna_tavolo(p_id uuid, p_versione int, p_stato jsonb) returns int
language sql security definer set search_path = '' as $$
  update public.tavoli set versione = versione + 1, stato = p_stato, aggiornato = now()
  where id = p_id and versione = p_versione
  returning versione;
$$;

revoke execute on function public.crea_tavolo(jsonb), public.leggi_tavolo(uuid), public.aggiorna_tavolo(uuid, int, jsonb) from public, authenticated;
grant execute on function public.crea_tavolo(jsonb), public.leggi_tavolo(uuid), public.aggiorna_tavolo(uuid, int, jsonb) to anon;
