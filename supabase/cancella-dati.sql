-- PRIMA svuota le FOTO (Supabase non permette di cancellarle da SQL): Dashboard → Storage → bucket "foto" →
-- seleziona tutto → Delete (oppure i tre puntini sul bucket → Empty bucket).
-- Da lanciare a fine gennaio 2027 (promesso nell'informativa privacy).
-- Supabase → SQL Editor → Run. Cancella account, profili, risposte, missioni e assegnazioni;
-- azzera impostazioni, orario e luogo.
delete from auth.users;
delete from public.missioni;
delete from public.fanta_voci; -- squadre e punti del FantaCapodanno spariscono già insieme agli account
update public.impostazioni
  set costo_totale = null, quota_fissa = false, tema = '', attivita = '', scadenza_modifiche = null,
      missioni_visibili = false, classifica_visibile = false, foto_aperte = false,
      fanta_visibile = false, fanta_scadenza_squadre = null, fanta_fine_punti = null
  where id = 1;
update public.riservato set orario = '', luogo = '', latitudine = null, longitudine = null where id = 1;
