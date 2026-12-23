-- Capodanno 2026/2027 — galleria foto (Supabase Storage, bucket privato "foto").
-- Da incollare UNA volta in Supabase → SQL Editor → Run, DOPO 04-quota-fissa.sql.

-- Interruttore: gli organizzatori aprono la galleria ai partecipanti approvati.
alter table public.impostazioni add column foto_aperte boolean not null default false;

-- Bucket privato: solo JPEG (il sito rimpicciolisce le foto prima di caricarle), massimo 5 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('foto', 'foto', false, 5242880, array['image/jpeg']);

create function public.foto_visibili() returns boolean
language sql stable security definer set search_path = public as $$
  select public.sono_organizzatore()
      or (public.approvato() and (select foto_aperte from impostazioni where id = 1));
$$;

create policy foto_leggi on storage.objects for select to authenticated
  using (bucket_id = 'foto' and public.foto_visibili());
-- Il nome del file inizia con l'id di chi carica: così si sa di chi è.
create policy foto_carica on storage.objects for insert to authenticated
  with check (bucket_id = 'foto' and public.foto_visibili() and starts_with(name, auth.uid()::text || '_'));
create policy foto_cancella on storage.objects for delete to authenticated
  using (bucket_id = 'foto' and (owner_id = auth.uid()::text or public.sono_organizzatore()));
