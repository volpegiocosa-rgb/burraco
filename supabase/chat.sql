-- Si esegue dopo schema.sql. Si può rieseguire: non cancella dati.
create table if not exists public.messaggi (
  id bigint generated always as identity primary key,
  chiave uuid not null unique,
  tavolo uuid not null references public.tavoli(id) on delete cascade,
  posto smallint not null check (posto between 0 and 3),
  nome text not null check (char_length(nome) between 1 and 16),
  testo text not null check (char_length(btrim(testo)) between 1 and 200 and char_length(testo) <= 200),
  creato timestamptz not null default now()
);
create index if not exists messaggi_tavolo_id on public.messaggi (tavolo, id desc);

-- nessuna policy: la tabella si usa solo dalle funzioni qui sotto
alter table public.messaggi enable row level security;
revoke all on public.messaggi from anon, authenticated;

-- la stessa chiave è un nuovo tentativo dello stesso invio: non si duplica
create or replace function public.scrivi_messaggio(p_chiave uuid, p_tavolo uuid, p_posto int, p_nome text, p_testo text) returns void
language sql security definer set search_path = '' as $$
  insert into public.messaggi (chiave, tavolo, posto, nome, testo)
  values (p_chiave, p_tavolo, p_posto, p_nome, p_testo)
  on conflict (chiave) do nothing;
$$;

-- gli ultimi 50, dal più vecchio
create or replace function public.leggi_messaggi(p_tavolo uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'posto', posto, 'nome', nome, 'testo', testo, 'creato', creato) order by id), '[]')
  from (select * from public.messaggi where tavolo = p_tavolo order by id desc limit 50) ultimi;
$$;

revoke execute on function public.scrivi_messaggio(uuid, uuid, int, text, text), public.leggi_messaggi(uuid) from public, authenticated;
grant execute on function public.scrivi_messaggio(uuid, uuid, int, text, text), public.leggi_messaggi(uuid) to anon;
