-- Capodanno 2026/2027 — scelta tra quota divisa e quota fissa.
-- Da incollare UNA volta in Supabase → SQL Editor → Run, DOPO 03-dettagli-riservati.sql.
-- false = costo_totale diviso tra i «Sì» approvati; true = costo_totale è già la quota a persona.
alter table public.impostazioni add column quota_fissa boolean not null default false;
