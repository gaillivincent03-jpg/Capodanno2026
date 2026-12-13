-- Capodanno 2026/2027 — orario e luogo visibili solo ad approvati e organizzatori.
-- Da incollare UNA volta in Supabase → SQL Editor → Run, DOPO 02-approvazione-missioni.sql.

create table public.riservato (
  id int primary key default 1 check (id = 1), -- una sola riga
  orario text not null default '' check (length(orario) <= 100),
  luogo text not null default '' check (length(luogo) <= 200),
  latitudine numeric(9, 6) check (latitudine between -90 and 90),
  longitudine numeric(9, 6) check (longitudine between -180 and 180)
);
-- Luogo e coordinate non stanno in questo file (il repository è pubblico): si scrivono da Impostazioni.
insert into public.riservato (id, orario) select 1, orario from public.impostazioni where id = 1;

-- L'orario non sta più nelle impostazioni, che sono leggibili da chiunque.
alter table public.impostazioni drop column orario;

revoke all on public.riservato from anon;
grant select, update on public.riservato to authenticated;
alter table public.riservato enable row level security;
create policy riservato_leggi on public.riservato for select to authenticated
  using (public.approvato() or public.sono_organizzatore());
create policy riservato_modifica on public.riservato for update to authenticated
  using (public.sono_organizzatore()) with check (public.sono_organizzatore());
