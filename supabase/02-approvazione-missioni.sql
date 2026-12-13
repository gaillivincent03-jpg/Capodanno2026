-- Capodanno 2026/2027 — approvazione dei partecipanti + missioni segrete.
-- Da incollare UNA volta in Supabase → SQL Editor → Run, DOPO schema.sql.

-- ── Approvazione ───────────────────────────────────────────────────────────
alter table public.risposte
  add column stato text not null default 'in_attesa'
  check (stato in ('in_attesa', 'approvato', 'rifiutato'));

-- Solo un organizzatore può cambiare lo stato: per tutti gli altri viene ignorato.
create function public.proteggi_stato() returns trigger
language plpgsql as $$
begin
  if not public.sono_organizzatore() then
    new.stato := case when tg_op = 'INSERT' then 'in_attesa' else old.stato end;
  end if;
  return new;
end $$;
create trigger proteggi_stato before insert or update on public.risposte
  for each row execute function public.proteggi_stato();

-- "Aggiornato" cambia solo se cambia la risposta, non quando la si approva.
create or replace function public.tocca_aggiornato() returns trigger
language plpgsql as $$
begin
  new.consenso_il := old.consenso_il;
  if (new.nome_cognome, new.partecipa, new.allergie, new.proposte)
     is distinct from (old.nome_cognome, old.partecipa, old.allergie, old.proposte) then
    new.aggiornato_il := now();
  else
    new.aggiornato_il := old.aggiornato_il;
  end if;
  return new;
end $$;

create policy risposte_organizzatori on public.risposte for update to authenticated
  using (public.sono_organizzatore()) with check (public.sono_organizzatore());

create function public.approvato() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from risposte where user_id = auth.uid() and stato = 'approvato');
$$;

create or replace function public.numero_partecipanti() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from risposte where partecipa = 'si' and stato = 'approvato';
$$;

-- ── Interruttori ───────────────────────────────────────────────────────────
alter table public.impostazioni
  add column missioni_visibili boolean not null default false,
  add column classifica_visibile boolean not null default false;

create function public.missioni_visibili() returns boolean
language sql stable security definer set search_path = public as $$
  select missioni_visibili from impostazioni where id = 1;
$$;

-- ── Missioni ───────────────────────────────────────────────────────────────
create table public.missioni (
  id bigint generated always as identity primary key,
  titolo text not null check (length(trim(titolo)) between 1 and 150),
  descrizione text not null default '' check (length(descrizione) <= 2000),
  punti int not null default 1 check (punti between 0 and 1000),
  creata_il timestamptz not null default now()
);

create table public.assegnazioni (
  id bigint generated always as identity primary key,
  missione_id bigint not null references public.missioni on delete cascade,
  user_id uuid not null references public.profili on delete cascade,
  completata boolean not null default false,
  completata_il timestamptz,
  unique (missione_id, user_id)
);

create function public.segna_completata() returns trigger
language plpgsql as $$
begin
  new.completata_il := case when new.completata then coalesce(old.completata_il, now()) end;
  return new;
end $$;
create trigger segna_completata before update on public.assegnazioni
  for each row execute function public.segna_completata();

grant select, insert, update, delete on public.missioni, public.assegnazioni to authenticated;
revoke all on public.missioni, public.assegnazioni from anon;
grant execute on function public.approvato(), public.missioni_visibili() to authenticated;

alter table public.missioni enable row level security;
alter table public.assegnazioni enable row level security;

-- Organizzatori: tutto. Partecipanti approvati: solo leggere le PROPRIE, e solo a missioni accese.
create policy missioni_organizzatori on public.missioni for all to authenticated
  using (public.sono_organizzatore()) with check (public.sono_organizzatore());
create policy missioni_mie on public.missioni for select to authenticated
  using (public.missioni_visibili() and public.approvato() and exists (
    select 1 from public.assegnazioni a where a.missione_id = missioni.id and a.user_id = auth.uid()));

create policy assegnazioni_organizzatori on public.assegnazioni for all to authenticated
  using (public.sono_organizzatore()) with check (public.sono_organizzatore());
create policy assegnazioni_mie on public.assegnazioni for select to authenticated
  using (user_id = auth.uid() and public.missioni_visibili() and public.approvato());

-- ── Classifica ─────────────────────────────────────────────────────────────
-- Organizzatori sempre; partecipanti approvati solo con "Mostra la classifica" acceso. Solo nome e punti.
create function public.classifica() returns table (nome text, punti int)
language sql stable security definer set search_path = public as $$
  select r.nome_cognome, coalesce(sum(m.punti) filter (where a.completata), 0)::int
  from risposte r
  left join assegnazioni a on a.user_id = r.user_id
  left join missioni m on m.id = a.missione_id
  where r.partecipa = 'si' and r.stato = 'approvato'
    and (sono_organizzatore()
         or ((select classifica_visibile from impostazioni where id = 1) and approvato()))
  group by r.user_id, r.nome_cognome
  order by 2 desc, 1;
$$;
revoke all on function public.classifica() from public, anon;
grant execute on function public.classifica() to authenticated;
