-- Capodanno 2026/2027 — FantaCapodanno: squadre di invitati + bonus/malus dati dagli organizzatori.
-- Da incollare UNA volta in Supabase → SQL Editor → Run, DOPO 05-foto.sql.
-- Regole (le controlla il database, non la pagina):
--   squadra da 1 a 5 partecipanti confermati, sé stessi esclusi, un capitano che vale doppio;
--   squadre modificabili fino a fanta_scadenza_squadre, poi bloccate e visibili a tutti;
--   bonus/malus dati solo dagli organizzatori, al massimo una volta a persona, fino a fanta_fine_punti;
--   il catalogo e il dettaglio dei punti restano segreti: ai giocatori arrivano solo i totali.

-- ── Impostazioni ───────────────────────────────────────────────────────────
alter table public.impostazioni
  add column fanta_visibile boolean not null default false,
  add column fanta_scadenza_squadre timestamptz, -- vuota = nessun limite
  add column fanta_fine_punti timestamptz;       -- vuota = nessun limite

create function public.fanta_visibile() returns boolean
language sql stable security definer set search_path = public as $$
  select fanta_visibile from impostazioni where id = 1;
$$;
create function public.fanta_squadre_aperte() returns boolean
language sql stable security definer set search_path = public as $$
  select fanta_scadenza_squadre is null or now() < fanta_scadenza_squadre from impostazioni where id = 1;
$$;
create function public.fanta_punti_aperti() returns boolean
language sql stable security definer set search_path = public as $$
  select fanta_fine_punti is null or now() < fanta_fine_punti from impostazioni where id = 1;
$$;
-- Partecipante confermato: approvato e ha risposto Sì.
create function public.confermato(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from risposte where user_id = u and stato = 'approvato' and partecipa = 'si');
$$;

-- ── Tabelle ────────────────────────────────────────────────────────────────
create table public.fanta_voci (
  id bigint generated always as identity primary key,
  testo text not null check (length(trim(testo)) between 1 and 200),
  punti int not null check (punti between -1000 and 1000),
  creata_il timestamptz not null default now()
);

create table public.fanta_punti (
  id bigint generated always as identity primary key,
  voce_id bigint not null references public.fanta_voci on delete cascade,
  user_id uuid not null references public.profili on delete cascade,
  assegnato_il timestamptz not null default now(),
  unique (voce_id, user_id) -- ogni voce al massimo una volta a persona
);

create table public.fanta_squadre (
  user_id uuid primary key references public.profili on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 60),
  aggiornata_il timestamptz not null default now()
);

create table public.fanta_membri (
  squadra_id uuid not null references public.fanta_squadre on delete cascade,
  membro_id uuid not null references public.profili on delete cascade,
  capitano boolean not null default false,
  primary key (squadra_id, membro_id),
  check (squadra_id <> membro_id)
);
create unique index fanta_un_capitano on public.fanta_membri (squadra_id) where capitano;

revoke all on public.fanta_voci, public.fanta_punti, public.fanta_squadre, public.fanta_membri from anon, authenticated;
grant select, insert, update, delete on public.fanta_voci to authenticated;
grant select, insert, delete on public.fanta_punti to authenticated;
-- fanta_squadre e fanta_membri: nessun accesso diretto, solo dalle funzioni qui sotto.
alter table public.fanta_voci enable row level security;
alter table public.fanta_punti enable row level security;
alter table public.fanta_squadre enable row level security;
alter table public.fanta_membri enable row level security;

-- Catalogo: solo organizzatori; dopo la fine dei punti non si tocca più (la classifica è definitiva).
create policy fanta_voci_leggi on public.fanta_voci for select to authenticated using (public.sono_organizzatore());
create policy fanta_voci_crea on public.fanta_voci for insert to authenticated
  with check (public.sono_organizzatore() and public.fanta_punti_aperti());
create policy fanta_voci_modifica on public.fanta_voci for update to authenticated
  using (public.sono_organizzatore() and public.fanta_punti_aperti())
  with check (public.sono_organizzatore() and public.fanta_punti_aperti());
create policy fanta_voci_cancella on public.fanta_voci for delete to authenticated
  using (public.sono_organizzatore() and public.fanta_punti_aperti());

create policy fanta_punti_leggi on public.fanta_punti for select to authenticated using (public.sono_organizzatore());
create policy fanta_punti_dai on public.fanta_punti for insert to authenticated
  with check (public.sono_organizzatore() and public.fanta_punti_aperti() and public.confermato(user_id));
create policy fanta_punti_togli on public.fanta_punti for delete to authenticated
  using (public.sono_organizzatore() and public.fanta_punti_aperti());

-- ── Squadra: si salva tutta insieme, con tutti i controlli ─────────────────
create function public.fanta_salva_squadra(p_nome text, p_membri uuid[], p_capitano uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  n int := coalesce(cardinality(p_membri), 0);
begin
  if not (fanta_visibile() and confermato(auth.uid())) then
    raise exception 'FANTA: Il FantaCapodanno è per i partecipanti confermati.';
  end if;
  if not fanta_squadre_aperte() then
    raise exception 'FANTA: Squadre bloccate: la scadenza è passata.';
  end if;
  if length(trim(coalesce(p_nome, ''))) not between 1 and 60 then
    raise exception 'FANTA: Il nome della squadra deve avere da 1 a 60 caratteri.';
  end if;
  if n < 1 or n > 5 then
    raise exception 'FANTA: La squadra deve avere da 1 a 5 persone.';
  end if;
  if (select count(distinct m) from unnest(p_membri) m) <> n then
    raise exception 'FANTA: Hai scelto due volte la stessa persona.';
  end if;
  if auth.uid() = any (p_membri) then
    raise exception 'FANTA: Non puoi mettere te stesso in squadra.';
  end if;
  if exists (select 1 from unnest(p_membri) m where not confermato(m)) then
    raise exception 'FANTA: Puoi scegliere solo partecipanti confermati.';
  end if;
  if p_capitano is null or not (p_capitano = any (p_membri)) then
    raise exception 'FANTA: Scegli il capitano tra i membri della squadra.';
  end if;

  insert into fanta_squadre (user_id, nome, aggiornata_il) values (auth.uid(), trim(p_nome), now())
    on conflict (user_id) do update set nome = excluded.nome, aggiornata_il = now();
  delete from fanta_membri where squadra_id = auth.uid();
  insert into fanta_membri (squadra_id, membro_id, capitano)
    select auth.uid(), m, m = p_capitano from unnest(p_membri) m;
end $$;

-- Punti (solo il totale) di ogni partecipante confermato: servono per scegliere e seguire la squadra.
create function public.fanta_invitati() returns table (user_id uuid, nome text, punti int)
language sql stable security definer set search_path = public as $$
  select r.user_id, r.nome_cognome, coalesce(sum(v.punti), 0)::int
  from risposte r
  left join fanta_punti p on p.user_id = r.user_id
  left join fanta_voci v on v.id = p.voce_id
  where r.partecipa = 'si' and r.stato = 'approvato'
    and (sono_organizzatore() or (fanta_visibile() and approvato()))
  group by r.user_id, r.nome_cognome
  order by 2;
$$;

create function public.fanta_mia_squadra() returns table (nome text, membro_id uuid, capitano boolean)
language sql stable security definer set search_path = public as $$
  select s.nome, m.membro_id, m.capitano
  from fanta_squadre s left join fanta_membri m on m.squadra_id = s.user_id
  where s.user_id = auth.uid();
$$;

-- Tutte le squadre, una riga per membro: agli organizzatori sempre, ai giocatori dopo la scadenza.
create function public.fanta_squadre() returns table (giocatore text, squadra text, membro text, capitano boolean, punti int)
language sql stable security definer set search_path = public as $$
  select g.nome_cognome, s.nome, r.nome_cognome, m.capitano,
         (select coalesce(sum(v.punti), 0)::int from fanta_punti p join fanta_voci v on v.id = p.voce_id where p.user_id = m.membro_id)
  from fanta_squadre s
  join risposte g on g.user_id = s.user_id
  join fanta_membri m on m.squadra_id = s.user_id
  join risposte r on r.user_id = m.membro_id
  where sono_organizzatore() or (fanta_visibile() and approvato() and not fanta_squadre_aperte())
  order by 2, 1, m.capitano desc, 3;
$$;

-- ── Classifica unica: missioni + squadra (capitano ×2) ─────────────────────
drop function public.classifica();
create function public.classifica() returns table (nome text, squadra text, missioni int, fanta int, totale int)
language sql stable security definer set search_path = public as $$
  with mis as (
    select r.user_id, r.nome_cognome as nome, coalesce(sum(m.punti) filter (where a.completata), 0)::int as missioni
    from risposte r
    left join assegnazioni a on a.user_id = r.user_id
    left join missioni m on m.id = a.missione_id
    where r.partecipa = 'si' and r.stato = 'approvato'
    group by r.user_id, r.nome_cognome
  ), pp as (
    select p.user_id, sum(v.punti)::int as punti from fanta_punti p join fanta_voci v on v.id = p.voce_id group by p.user_id
  ), fa as (
    select fm.squadra_id as user_id, sum(coalesce(pp.punti, 0) * case when fm.capitano then 2 else 1 end)::int as fanta
    from fanta_membri fm left join pp on pp.user_id = fm.membro_id
    group by fm.squadra_id
  )
  select mis.nome, s.nome, mis.missioni, coalesce(fa.fanta, 0), mis.missioni + coalesce(fa.fanta, 0)
  from mis
  left join fanta_squadre s on s.user_id = mis.user_id
  left join fa on fa.user_id = mis.user_id
  where sono_organizzatore() or ((select classifica_visibile from impostazioni where id = 1) and approvato())
  order by 5 desc, 1;
$$;

revoke all on function public.fanta_visibile(), public.fanta_squadre_aperte(), public.fanta_punti_aperti(), public.confermato(uuid),
  public.fanta_salva_squadra(text, uuid[], uuid), public.fanta_invitati(), public.fanta_mia_squadra(), public.fanta_squadre(),
  public.classifica() from public, anon;
grant execute on function public.fanta_visibile(), public.fanta_squadre_aperte(), public.fanta_punti_aperti(), public.confermato(uuid),
  public.fanta_salva_squadra(text, uuid[], uuid), public.fanta_invitati(), public.fanta_mia_squadra(), public.fanta_squadre(),
  public.classifica() to authenticated;
