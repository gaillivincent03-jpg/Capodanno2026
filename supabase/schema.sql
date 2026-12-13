-- Capodanno 2026/2027 — schema del database.
-- Da incollare UNA volta in Supabase → SQL Editor → Run.

-- ── Tabelle ────────────────────────────────────────────────────────────────
create table public.profili (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  ruolo text not null default 'ospite' check (ruolo in ('ospite', 'organizzatore')),
  creato_il timestamptz not null default now()
);

create table public.impostazioni (
  id int primary key default 1 check (id = 1), -- una sola riga
  orario text not null default '' check (length(orario) <= 100),
  costo_totale numeric(10, 2) check (costo_totale >= 0),
  tema text not null default '' check (length(tema) <= 300),
  attivita text not null default '' check (length(attivita) <= 3000),
  scadenza_modifiche timestamptz,
  iscrizioni_aperte boolean not null default true
);
insert into public.impostazioni (id) values (1);

create table public.risposte (
  user_id uuid primary key default auth.uid() references public.profili on delete cascade,
  nome_cognome text not null check (length(trim(nome_cognome)) between 2 and 100),
  partecipa text not null check (partecipa in ('si', 'no', 'saluto')),
  allergie text not null check (length(trim(allergie)) between 1 and 500),
  proposte text not null default '' check (length(proposte) <= 1000),
  consenso_il timestamptz not null default now(),
  aggiornato_il timestamptz not null default now()
);

-- ── Funzioni di supporto ───────────────────────────────────────────────────
create function public.sono_organizzatore() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profili where id = auth.uid() and ruolo = 'organizzatore');
$$;

create function public.modifiche_aperte() returns boolean
language sql stable security definer set search_path = public as $$
  select iscrizioni_aperte and (scadenza_modifiche is null or now() < scadenza_modifiche)
  from impostazioni where id = 1;
$$;

-- Solo un numero: serve alla Home per la quota stimata, non espone nomi.
create function public.numero_partecipanti() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from risposte where partecipa = 'si';
$$;

-- Diritto alla cancellazione: l'utente elimina il proprio account (e a cascata profilo e risposta).
create function public.cancella_account() returns void
language sql security definer set search_path = public as $$
  delete from auth.users where id = auth.uid();
$$;

-- Profilo creato in automatico alla registrazione.
create function public.nuovo_profilo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profili (id, email) values (new.id, new.email);
  return new;
end $$;
create trigger nuovo_profilo after insert on auth.users
  for each row execute function public.nuovo_profilo();

create function public.tocca_aggiornato() returns trigger
language plpgsql as $$
begin
  new.aggiornato_il := now();
  new.consenso_il := old.consenso_il;
  return new;
end $$;
create trigger tocca_aggiornato before update on public.risposte
  for each row execute function public.tocca_aggiornato();

-- ── Permessi ───────────────────────────────────────────────────────────────
-- Espliciti: funzionano anche se "Grant API access to new tables automatically" è spento.
grant usage on schema public to anon, authenticated;
grant select on public.impostazioni to anon, authenticated;
grant update on public.impostazioni to authenticated;
grant select on public.profili to authenticated;
grant select, insert, update, delete on public.risposte to authenticated;
grant execute on function public.sono_organizzatore(), public.modifiche_aperte() to anon, authenticated;
revoke all on public.profili, public.risposte from anon;
revoke update on public.profili from authenticated;
grant update (ruolo) on public.profili to authenticated; -- l'unica colonna modificabile
revoke all on function public.cancella_account() from public, anon;
grant execute on function public.cancella_account() to authenticated;
grant execute on function public.numero_partecipanti() to anon, authenticated;

alter table public.profili enable row level security;
alter table public.impostazioni enable row level security;
alter table public.risposte enable row level security;

-- profili: vedo il mio; gli organizzatori vedono tutti e cambiano i ruoli.
-- Nessuno può promuovere se stesso: per fare update bisogna GIÀ essere organizzatore.
create policy profili_leggi on public.profili for select to authenticated
  using (id = auth.uid() or public.sono_organizzatore());
create policy profili_ruolo on public.profili for update to authenticated
  using (public.sono_organizzatore()) with check (public.sono_organizzatore());

-- impostazioni: tutti leggono, solo gli organizzatori modificano.
create policy impostazioni_leggi on public.impostazioni for select to anon, authenticated
  using (true);
create policy impostazioni_modifica on public.impostazioni for update to authenticated
  using (public.sono_organizzatore()) with check (public.sono_organizzatore());

-- risposte: ognuno la propria, solo entro la scadenza; gli organizzatori leggono tutte.
create policy risposte_leggi on public.risposte for select to authenticated
  using (user_id = auth.uid() or public.sono_organizzatore());
create policy risposte_inserisci on public.risposte for insert to authenticated
  with check (user_id = auth.uid() and public.modifiche_aperte());
create policy risposte_modifica on public.risposte for update to authenticated
  using (user_id = auth.uid() and public.modifiche_aperte())
  with check (user_id = auth.uid() and public.modifiche_aperte());
create policy risposte_cancella on public.risposte for delete to authenticated
  using (user_id = auth.uid());

-- ── Primo organizzatore ────────────────────────────────────────────────────
-- Dopo esserti registrato sul sito, togli il "--" e metti la tua email, poi Run:
-- update public.profili set ruolo = 'organizzatore' where email = 'tua@email.it';
