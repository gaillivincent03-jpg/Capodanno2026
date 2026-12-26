# Capodanno 2026/2027

Sito della festa: Home con conto alla rovescia, registrazione, modulo di partecipazione, pannello per gli
organizzatori e impostazioni. Pagina statica (HTML/CSS/JS, nessuna compilazione) su **GitHub Pages**; account e
dati su **Supabase** (gratis, server UE).

## File
- `index.html`, `style.css`, `app.js`: il sito. Le sezioni si cambiano con `#home`, `#modulo`, ecc.
- `calcoli.js` + `calcoli.test.mjs`: conti puri (quota, conto alla rovescia, scadenza, CSV). Test: `node --test`
- `config.js`: indirizzo e chiave pubblica di Supabase.
- `supabase/schema.sql`: tabelle e regole di sicurezza (RLS). `supabase/cancella-dati.sql`: da lanciare a fine gennaio 2027.

## Messa online (una volta sola)
1. **Supabase**: crea un account su supabase.com → *New project*, regione **Central EU (Frankfurt)**.
2. *SQL Editor* → incolla tutto `supabase/schema.sql` → *Run*. Poi, in nuove query e in ordine, `supabase/02-approvazione-missioni.sql`, `supabase/03-dettagli-riservati.sql`, `supabase/04-quota-fissa.sql`, `supabase/05-foto.sql` (galleria foto) e `supabase/06-fanta.sql` (FantaCapodanno) → *Run*.
3. *Authentication → Sign In / Providers → Email*: spegni **Confirm email**.
4. *Authentication → URL Configuration*: metti in *Site URL* e *Redirect URLs* l'indirizzo GitHub Pages (es. `https://NOMEUTENTE.github.io/capodanno/`).
5. *Project Settings → API*: copia *Project URL* e chiave *anon public* in `config.js`.
6. **GitHub**: crea un repository pubblico `capodanno`, carica i file, poi *Settings → Pages → Deploy from branch → main / root*.
7. Registrati sul sito, poi in *SQL Editor* lancia l'ultima riga di `schema.sql` con la tua email: diventi organizzatore.
   Gli altri organizzatori li nomini dal pannello *Organizzatori*.

## Prova in locale
`python -m http.server 8000` in questa cartella, poi apri http://localhost:8000 (aggiungi `http://localhost:8000` ai Redirect URLs di Supabase).

## Da ricordare
- **Fine gennaio 2027**: lancia `supabase/cancella-dati.sql` (promesso nell'informativa privacy).
  Prima svuota le foto a mano: Dashboard → Storage → foto (vedi in cima al file).
- Password dimenticata: la manda Supabase via email (poche all'ora con il piano gratuito).
- Supabase gratuito mette in pausa i progetti fermi da 7 giorni: basta aprirlo dalla dashboard per riattivarlo.
