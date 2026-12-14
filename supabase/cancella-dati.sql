-- Da lanciare a fine gennaio 2027 (promesso nell'informativa privacy).
-- Supabase → SQL Editor → Run. Cancella account, profili, risposte, missioni e assegnazioni;
-- azzera impostazioni, orario e luogo.
delete from auth.users;
delete from public.missioni;
update public.impostazioni
  set costo_totale = null, quota_fissa = false, tema = '', attivita = '', scadenza_modifiche = null,
      missioni_visibili = false, classifica_visibile = false
  where id = 1;
update public.riservato set orario = '', luogo = '', latitudine = null, longitudine = null where id = 1;
