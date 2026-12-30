import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { MEZZANOTTE, tempoMancante, quotaPerPersona, modificheAperte, conteggi, csv, puntiTotali, leggiCoordinate, dimensioniRidotte, assegnaBilanciate, leggiMissioni, leggiVoci, posizioni, idAgente, difficolta, aGruppi } from './calcoli.js?v=23'; // ?v=N: cambiarlo a ogni pubblicazione, così il browser non usa la copia vecchia

const $ = (id) => document.getElementById(id);
const configurato = !SUPABASE_URL.startsWith('INSERISCI');
const sb = configurato ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const VISTE = ['home', 'accedi', 'nuova-password', 'modulo', 'missioni', 'foto', 'fanta', 'classifica', 'organizzatori', 'gestisci-missioni', 'gestisci-fanta', 'impostazioni', 'privacy'];
const SOLO_ORGANIZZATORI = ['organizzatori', 'gestisci-missioni', 'gestisci-fanta', 'impostazioni'];
const ETICHETTE = { si: 'Sì', no: 'No', saluto: 'Solo saluto' };
const STATI = { in_attesa: 'In attesa', approvato: 'Approvato', rifiutato: 'Rifiutato' };
const STATI_MIO = {
  in_attesa: '⏳ In attesa di approvazione da parte degli organizzatori.',
  approvato: '✅ Approvato: ci vediamo alla festa!',
  rifiutato: '❌ Non confermato: contatta gli organizzatori.',
};
const DA_CONFERMARE = 'Da confermare';
const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const data = (iso) => new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Rome' });

let utente = null;
let ruolo = null;
let imp = null;
let recupero = false;
let modo = 'accedi';
let risposteOrg = [];
let statoMio = null; // stato della MIA risposta: decide se vedo le missioni

// ── Messaggi ───────────────────────────────────────────────────────────────
let timerAvviso;
function avviso(testo, errore = false) {
  const el = $('avviso');
  el.textContent = testo;
  el.classList.toggle('errore', errore);
  el.hidden = false;
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => (el.hidden = true), 7000);
}
const TRADUZIONI = [
  [/duplicate key.*fanta_punti/i, 'Questo bonus o malus è già stato dato a questa persona.'],
  [/row-level security.*fanta_/i, 'Non è possibile: l’assegnazione dei punti del FantaCapodanno è chiusa.'],
  [/invalid login credentials/i, 'Email o password sbagliate.'],
  [/already registered/i, 'Esiste già un account con questa email: accedi.'],
  [/row-level security/i, 'Non è possibile: le modifiche sono chiuse (scadenza passata o iscrizioni chiuse).'],
  [/password should be/i, 'La password deve avere almeno 8 caratteri.'],
  [/rate limit|for security purposes/i, 'Troppi tentativi: riprova tra qualche minuto.'],
  [/failed to fetch|network/i, 'Connessione assente: riprova.'],
  [/duplicate key/i, 'Questa missione è già assegnata a questa persona.'],
  [/exceeded the maximum allowed size|payload too large/i, 'Foto troppo grande.'],
  [/mime type/i, 'Formato non permesso: si caricano solo foto.'],
  [/FANTA: (.*)/, (m) => m[1]],
  [/function public\.fanta_|fanta_\w+" does not exist/i, 'FantaCapodanno non ancora attivato: va eseguito 06-fanta.sql su Supabase.'],
  [/bucket not found/i, 'Galleria non ancora attivata: va eseguito 05-foto.sql su Supabase.'],
];
function traduci(e) {
  const msg = e?.message ?? String(e);
  const t = TRADUZIONI.find(([re]) => re.test(msg));
  if (!t) return msg;
  return typeof t[1] === 'function' ? t[1](msg.match(t[0])) : t[1];
}
const errore = (e) => avviso(traduci(e), true);
// Le chiamate Supabase restituiscono { data, error }: questa le trasforma in eccezioni.
function ok({ data, error }) {
  if (error) throw error;
  return data;
}
// Con un modulo: il suo pulsante resta disattivato finché la richiesta non finisce (niente doppi invii).
async function prova(fn, modulo) {
  const b = modulo?.querySelector('[type="submit"]');
  const testo = b?.textContent;
  if (b) {
    b.disabled = true;
    b.textContent = 'Attendi…';
  }
  try {
    await fn();
  } catch (e) {
    errore(e);
  } finally {
    if (b) {
      b.disabled = false;
      b.textContent = testo;
    }
  }
}

// ── Navigazione ────────────────────────────────────────────────────────────
function mostra() {
  let v = location.hash.slice(1);
  if (recupero) v = 'nuova-password';
  if (!VISTE.includes(v)) v = 'home';
  const vede = {
    ospite: configurato && !utente,
    utente: !!utente,
    organizzatore: ruolo === 'organizzatore',
    missioni: !!utente && !!imp?.missioni_visibili && statoMio === 'approvato',
    foto: !!utente && !!imp?.foto_aperte && (ruolo === 'organizzatore' || statoMio === 'approvato'),
    fanta: !!utente && !!imp?.fanta_visibile && (ruolo === 'organizzatore' || statoMio === 'approvato'),
    classifica: !!utente && (ruolo === 'organizzatore' || (!!imp?.classifica_visibile && statoMio === 'approvato')),
  };
  if (['modulo', 'missioni', 'foto', 'fanta', 'classifica'].includes(v) && !utente) v = 'accedi';
  if (v === 'missioni' && !vede.missioni) v = 'modulo';
  if (v === 'foto' && !vede.foto) v = 'modulo';
  if (v === 'fanta' && !vede.fanta) v = 'modulo';
  if (v === 'classifica' && !vede.classifica) v = 'modulo';
  if (SOLO_ORGANIZZATORI.includes(v) && !vede.organizzatore) v = utente ? 'modulo' : 'accedi';
  if (v === 'accedi' && utente) v = 'modulo';
  if (!configurato && ['accedi', 'modulo', 'nuova-password'].includes(v)) v = 'home';

  for (const s of document.querySelectorAll('.vista')) s.hidden = s.id !== 'v-' + v;
  for (const el of document.querySelectorAll('[data-se]')) el.hidden = !vede[el.dataset.se];
  for (const a of document.querySelectorAll('nav a')) {
    if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  $('cta').href = utente ? '#modulo' : '#accedi';
  $('cta').textContent = utente ? 'Il mio modulo' : 'Registrati e conferma';
  $('cta').hidden = !configurato;

  if (v === 'modulo') prova(caricaModulo);
  if (v === 'missioni') prova(caricaMissioni);
  if (v === 'foto') prova(caricaFoto);
  if (v === 'fanta') prova(caricaFanta);
  if (v === 'classifica') prova(caricaClassifica);
  if (v === 'organizzatori') prova(caricaOrganizzatori);
  if (v === 'gestisci-missioni') prova(caricaGestione);
  if (v === 'gestisci-fanta') prova(caricaGestioneFanta);
  if (v === 'impostazioni') prova(riempiImpostazioni);
}
addEventListener('hashchange', () => {
  mostra();
  scrollTo(0, 0);
});

// ── Home ───────────────────────────────────────────────────────────────────
function aggiornaConto() {
  const t = tempoMancante(MEZZANOTTE, new Date());
  if (t.finito) {
    $('conto').innerHTML = '<p class="buon-anno">Buon anno! 🎉</p>';
    return false;
  }
  for (const k of ['giorni', 'ore', 'minuti', 'secondi']) $('c-' + k).textContent = String(t[k]).padStart(2, '0');
  return true;
}
if (aggiornaConto()) {
  const timer = setInterval(() => aggiornaConto() || clearInterval(timer), 1000);
}

// Orario e luogo: il database li dà solo ad approvati e organizzatori. Per tutti gli altri
// (o se la richiesta fallisce) restano nascosti: nella pagina pubblica non c'è scritto niente.
let riservato = null;
async function caricaRiservato() {
  const { data } = utente ? await sb.from('riservato').select('*').maybeSingle() : { data: null };
  riservato = data ?? null;
  const vede = !!riservato;
  $('bloccato').hidden = vede;
  $('conto').hidden = !vede;
  $('ci-vediamo').hidden = !vede;
  $('ci-vediamo').textContent = riservato?.orario ? `Ci vediamo dalle ${riservato.orario}` : 'Orario da confermare';
  $('sopra').textContent = riservato?.luogo || 'Festa privata';
  if (vede) $('i-luogo').textContent = riservato.luogo || DA_CONFERMARE;
  else $('i-luogo').replaceChildren(elemento('span', '🔒'), ' Visibile dopo l’approvazione');
  $('i-luogo').firstElementChild?.setAttribute('aria-hidden', 'true');
  const la = Number(riservato?.latitudine);
  const lo = Number(riservato?.longitudine);
  const mappa = vede && riservato.latitudine != null && riservato.longitudine != null;
  $('i-mappa').hidden = $('i-maps').hidden = !mappa;
  if (mappa) {
    $('i-mappa').src = `https://www.openstreetmap.org/export/embed.html?bbox=${lo - 0.008}%2C${la - 0.004}%2C${lo + 0.008}%2C${la + 0.004}&layer=mapnik&marker=${la}%2C${lo}`;
    $('i-maps').href = `https://www.google.com/maps/search/?api=1&query=${la},${lo}`;
  } else {
    $('i-mappa').removeAttribute('src');
    $('i-maps').removeAttribute('href');
  }
}

async function caricaImpostazioni() {
  if (configurato) imp = ok(await sb.from('impostazioni').select('*').single());
  const n = configurato ? ok(await sb.rpc('numero_partecipanti')) : 0;
  const q = quotaPerPersona(imp?.costo_totale, n, imp?.quota_fissa);
  $('i-quota').textContent = !q
    ? `${DA_CONFERMARE}: dipende da quanti saremo`
    : imp.quota_fissa
      ? `${euro.format(q)} a testa`
      : `Circa ${euro.format(q)} a testa`;
  $('i-tema').textContent = imp?.tema || DA_CONFERMARE;
  const righe = (imp?.attivita ?? '').split('\n').map((r) => r.trim()).filter(Boolean);
  const box = $('i-attivita');
  box.replaceChildren();
  if (righe.length) {
    const ul = document.createElement('ul');
    for (const r of righe) ul.append(Object.assign(document.createElement('li'), { textContent: r }));
    box.append(ul);
  } else {
    box.append(Object.assign(document.createElement('p'), { textContent: `${DA_CONFERMARE}: le scriviamo a breve` }));
  }
}
const impostazioniPronte = caricaImpostazioni().catch(errore);

// ── Accesso ────────────────────────────────────────────────────────────────
function impostaModo(nuovo) {
  modo = nuovo;
  const reg = modo === 'registrati';
  $('t-accedi').textContent = reg ? 'Registrati' : 'Accedi';
  $('f-accedi').querySelector('button').textContent = reg ? 'Crea account' : 'Accedi';
  $('f-accedi').password.autocomplete = reg ? 'new-password' : 'current-password';
  $('vai-registrati').hidden = reg;
  $('vai-accedi').hidden = !reg;
}
$('vai-registrati').onclick = () => impostaModo('registrati');
$('vai-accedi').onclick = () => impostaModo('accedi');

$('f-accedi').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const credenziali = { email: f.email.value.trim(), password: f.password.value };
  prova(async () => {
    if (modo === 'registrati') {
      const d = ok(await sb.auth.signUp(credenziali));
      if (!d.session) return avviso('Ti abbiamo mandato un’email: apri il link per confermare l’account.');
      avviso('Account creato! Ora compila il modulo.');
    } else {
      ok(await sb.auth.signInWithPassword(credenziali));
    }
    f.reset();
    location.hash = '#modulo';
  }, f);
};

$('dimenticata').onclick = () => {
  const email = $('f-accedi').email.value.trim();
  if (!email) {
    $('f-accedi').email.focus();
    return avviso('Scrivi prima la tua email qui sopra.', true);
  }
  prova(async () => {
    ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
    avviso('Se l’email è registrata, ti arriva un link per scegliere una nuova password.');
  });
};

$('f-nuova-password').onsubmit = (e) => {
  e.preventDefault();
  if (!e.target.reportValidity()) return;
  prova(async () => {
    ok(await sb.auth.updateUser({ password: e.target.password.value }));
    recupero = false;
    e.target.reset();
    avviso('Password cambiata.');
    location.hash = '#modulo';
    mostra();
  }, e.target);
};

$('esci').onclick = () =>
  prova(async () => {
    ok(await sb.auth.signOut());
    location.hash = '#home';
  });

async function aggiornaUtente(u) {
  utente = u;
  ruolo = null;
  statoMio = null;
  if (u) {
    const [p, r] = await Promise.all([
      sb.from('profili').select('ruolo').eq('id', u.id).maybeSingle().then(ok),
      sb.from('risposte').select('stato').eq('user_id', u.id).maybeSingle().then(ok),
    ]);
    ruolo = p?.ruolo ?? 'ospite';
    statoMio = r?.stato ?? null;
  }
  await Promise.all([impostazioniPronte, caricaRiservato()]);
  mostra();
}
if (configurato) {
  sb.auth.onAuthStateChange((evento, sessione) => {
    if (evento === 'PASSWORD_RECOVERY') recupero = true;
    // Mai chiamare Supabase dentro questo callback (si blocca): rimando al giro successivo.
    setTimeout(() => aggiornaUtente(sessione?.user ?? null).catch(errore), 0);
  });
} else {
  avviso('Sito non ancora collegato al database: compila config.js (vedi README).', true);
  mostra();
}

// ── Il mio modulo ──────────────────────────────────────────────────────────
async function caricaModulo() {
  await impostazioniPronte;
  const f = $('f-modulo');
  $('m-email').value = utente.email;
  const r = ok(await sb.from('risposte').select('*').eq('user_id', utente.id).maybeSingle());
  f.nome_cognome.value = r?.nome_cognome ?? '';
  f.partecipa.value = r?.partecipa ?? '';
  f.allergie.value = r?.allergie ?? '';
  f.proposte.value = r?.proposte ?? '';
  f.consenso.checked = !!r;
  statoMio = r?.stato ?? null;
  $('m-approvazione').hidden = !r;
  $('m-approvazione').className = 'etichetta ' + (r?.stato ?? '');
  $('m-approvazione').textContent = r ? STATI_MIO[r.stato] : '';
  const aperto = modificheAperte(imp, new Date());
  $('m-campi').disabled = !aperto;
  $('cancella-risposta').hidden = !r;
  let stato = r ? `Risposta salvata il ${data(r.aggiornato_il)}.` : 'Non hai ancora risposto.';
  if (!aperto) stato += ' Le modifiche sono chiuse.';
  else if (imp?.scadenza_modifiche) stato += ` Puoi modificarla fino al ${data(imp.scadenza_modifiche)}.`;
  $('m-stato').textContent = stato;
}

$('f-modulo').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  prova(async () => {
    ok(
      await sb.from('risposte').upsert({
        user_id: utente.id,
        nome_cognome: f.nome_cognome.value.trim(),
        partecipa: f.partecipa.value,
        allergie: f.allergie.value.trim(),
        proposte: f.proposte.value.trim(),
      })
    );
    avviso('Risposta salvata 🎉');
    await Promise.all([caricaModulo(), caricaImpostazioni()]);
  }, f);
};

$('cancella-risposta').onclick = () => {
  if (!confirm('Cancellare la tua risposta? Non verrai più contato tra i presenti.')) return;
  prova(async () => {
    ok(await sb.from('risposte').delete().eq('user_id', utente.id));
    avviso('Risposta cancellata.');
    await Promise.all([caricaModulo(), caricaImpostazioni()]);
  });
};

$('cancella-account').onclick = () => {
  if (!confirm('Cancellare account e risposta? Non si torna indietro.')) return;
  prova(async () => {
    ok(await sb.rpc('cancella_account'));
    await sb.auth.signOut({ scope: 'local' });
    avviso('Account cancellato.');
    location.hash = '#home';
  });
};

// ── Organizzatori ──────────────────────────────────────────────────────────
function riga(celle, etichette = []) {
  const tr = document.createElement('tr');
  for (const [i, c] of celle.entries()) {
    const td = document.createElement('td');
    if (etichette[i]) td.dataset.etichetta = etichette[i]; // su telefono la cella diventa «Allergie: …»
    if (c instanceof Node) td.append(c);
    else td.textContent = c ?? '';
    tr.append(td);
  }
  return tr;
}
const NESSUNA = /^(nessun[ao]?|niente|no|-|\/)\.?$/i;
function bottone(testo, tipo, onclick) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: `bottone piccolo ${tipo || 'secondario'}`, textContent: testo });
  b.onclick = onclick;
  return b;
}
const elemento = (tag, testo, classe = '') => Object.assign(document.createElement(tag), { textContent: testo, className: classe });

async function caricaOrganizzatori() {
  await impostazioniPronte;
  const [risp, profili] = await Promise.all([
    sb.from('risposte').select('*, profili(email)').order('nome_cognome').then(ok),
    sb.from('profili').select('id, email, ruolo').order('email').then(ok),
  ]);
  risposteOrg = risp;
  const c = conteggi(risp);
  $('o-si').textContent = c.si;
  $('o-attesa').textContent = c.attesa;
  $('o-saluto').textContent = c.saluto;
  $('o-no').textContent = c.no;
  const q = quotaPerPersona(imp?.costo_totale, c.si, imp?.quota_fissa);
  $('o-quota').textContent = q ? euro.format(q) : '–';

  $('o-risposte').replaceChildren(
    ...risp.map((r) => {
      const azioni = document.createElement('div');
      azioni.className = 'riga-bottoni';
      for (const [stato, testo] of [['approvato', 'Approva'], ['rifiutato', 'Rifiuta']]) {
        if (r.stato === stato) continue;
        const b = bottone(testo, stato === 'rifiutato' ? 'pericolo' : '', () =>
          prova(async () => {
            ok(await sb.from('risposte').update({ stato }).eq('user_id', r.user_id));
            avviso(`${r.nome_cognome}: ${STATI[stato].toLowerCase()}.`);
            if (r.user_id === utente.id) {
              statoMio = stato;
              await caricaRiservato();
            }
            await Promise.all([caricaOrganizzatori(), caricaImpostazioni()]);
          })
        );
        b.setAttribute('aria-label', `${testo} ${r.nome_cognome}`);
        azioni.append(b);
      }
      const persona = elemento('div', '', 'persona');
      persona.append(elemento('b', r.nome_cognome), elemento('small', r.profili?.email ?? ''));
      const risposta = elemento('div', '', 'risposta');
      risposta.append(elemento('span', ETICHETTE[r.partecipa]), elemento('span', STATI[r.stato], 'etichetta ' + r.stato));
      return riga([persona, risposta, r.allergie, r.proposte, data(r.aggiornato_il), azioni], ['', '', 'Allergie', 'Proposte', 'Aggiornato', '']);
    })
  );
  const allergie = risp.filter((r) => r.stato === 'approvato' && r.partecipa !== 'no' && !NESSUNA.test(r.allergie.trim()));
  $('o-allergie').replaceChildren(
    ...(allergie.length
      ? allergie.map((r) => Object.assign(document.createElement('li'), { textContent: `${r.nome_cognome}: ${r.allergie}` }))
      : [Object.assign(document.createElement('li'), { textContent: 'Nessuna segnalata.' })])
  );
  $('o-profili').replaceChildren(
    ...profili.map((p) => {
      const b = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'bottone piccolo secondario',
        textContent: p.ruolo === 'organizzatore' ? 'Rendi ospite' : 'Rendi organizzatore',
        disabled: p.id === utente.id, // non ci si toglie il ruolo da soli
      });
      b.onclick = () =>
        prova(async () => {
          const nuovo = p.ruolo === 'organizzatore' ? 'ospite' : 'organizzatore';
          ok(await sb.from('profili').update({ ruolo: nuovo }).eq('id', p.id));
          avviso(`${p.email} ora è ${nuovo}.`);
          await caricaOrganizzatori();
        });
      return riga([p.email, p.ruolo, b]);
    })
  );
}

$('esporta').onclick = () => {
  const righe = [['Nome e Cognome', 'Email', 'Partecipa', 'Stato', 'Allergie/Intolleranze', 'Proposte', 'Aggiornato']];
  for (const r of risposteOrg)
    righe.push([r.nome_cognome, r.profili?.email, ETICHETTE[r.partecipa], STATI[r.stato], r.allergie, r.proposte, data(r.aggiornato_il)]);
  scaricaBlob(new Blob([csv(righe)], { type: 'text/csv;charset=utf-8' }), 'capodanno-risposte.csv');
};

// ── Impostazioni ───────────────────────────────────────────────────────────
const aLocale = (iso) => {
  const d = new Date(iso);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

async function riempiImpostazioni() {
  await impostazioniPronte;
  const f = $('f-impostazioni');
  f.orario.value = riservato?.orario ?? '';
  f.luogo.value = riservato?.luogo ?? '';
  f.coordinate.value = riservato?.latitudine != null ? `${riservato.latitudine}, ${riservato.longitudine}` : '';
  f.costo_totale.value = imp.costo_totale ?? '';
  f.quota_fissa.value = imp.quota_fissa ? 'si' : 'no';
  f.tema.value = imp.tema;
  f.attivita.value = imp.attivita;
  f.scadenza_modifiche.value = imp.scadenza_modifiche ? aLocale(imp.scadenza_modifiche) : '';
  f.iscrizioni_aperte.checked = imp.iscrizioni_aperte;
  f.missioni_visibili.checked = imp.missioni_visibili;
  f.classifica_visibile.checked = imp.classifica_visibile;
  f.foto_aperte.checked = imp.foto_aperte;
  f.fanta_visibile.checked = imp.fanta_visibile;
  f.fanta_scadenza_squadre.value = imp.fanta_scadenza_squadre ? aLocale(imp.fanta_scadenza_squadre) : '';
  f.fanta_fine_punti.value = imp.fanta_fine_punti ? aLocale(imp.fanta_fine_punti) : '';
}

$('f-impostazioni').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  prova(async () => {
    const coordinate = leggiCoordinate(f.coordinate.value);
    const salvate = ok(
      await sb
        .from('impostazioni')
        .update({
          costo_totale: f.costo_totale.value === '' ? null : Number(f.costo_totale.value),
          quota_fissa: f.quota_fissa.value === 'si',
          tema: f.tema.value.trim(),
          attivita: f.attivita.value.trim(),
          scadenza_modifiche: f.scadenza_modifiche.value ? new Date(f.scadenza_modifiche.value).toISOString() : null,
          iscrizioni_aperte: f.iscrizioni_aperte.checked,
          missioni_visibili: f.missioni_visibili.checked,
          classifica_visibile: f.classifica_visibile.checked,
          foto_aperte: f.foto_aperte.checked,
          fanta_visibile: f.fanta_visibile.checked,
          fanta_scadenza_squadre: f.fanta_scadenza_squadre.value ? new Date(f.fanta_scadenza_squadre.value).toISOString() : null,
          fanta_fine_punti: f.fanta_fine_punti.value ? new Date(f.fanta_fine_punti.value).toISOString() : null,
        })
        .eq('id', 1)
        .select()
    );
    if (!salvate.length) throw new Error('Non hai i permessi per modificare le impostazioni.');
    ok(await sb.from('riservato').update({ orario: f.orario.value.trim(), luogo: f.luogo.value.trim(), ...coordinate }).eq('id', 1));
    await caricaRiservato();
    await caricaImpostazioni();
    mostra(); // i link "Missioni", "Foto" e "FantaCapodanno" possono comparire o sparire
    avviso('Impostazioni salvate.');
  }, f);
};

// ── Missioni: vista del partecipante ───────────────────────────────────────
// ── Classifica unica (missioni + FantaCapodanno): podio per i primi 3, poi l'elenco ──
const MEDAGLIE = { 1: '🥇', 2: '🥈', 3: '🥉' };
const dettaglio = (r) => `missioni ${r.missioni} · squadra ${r.fanta}`;

function gradinoPodio(r) {
  const li = elemento('li', '', `gradino pos-${r.pos}`);
  const medaglia = elemento('span', MEDAGLIE[r.pos] ?? '', 'medaglia');
  medaglia.setAttribute('role', 'img');
  medaglia.setAttribute('aria-label', `${r.pos}° posto`);
  const chi = elemento('div', '', 'chi');
  chi.append(elemento('b', r.nome), r.squadra ? elemento('span', r.squadra, 'squadra') : '');
  const punti = elemento('p', '', 'punti');
  punti.append(elemento('b', String(r.totale)), ' punti');
  li.append(medaglia, chi, punti, elemento('p', dettaglio(r), 'nota dettaglio'), elemento('div', String(r.pos), 'base'));
  return li;
}

async function caricaClassifica() {
  const righe = posizioni(ok(await sb.rpc('classifica')));
  const podio = righe.slice(0, 3);
  // ordine sul palco: 2° a sinistra, 1° al centro, 3° a destra
  const palco = [podio[1], podio[0], podio[2]].filter(Boolean);
  $('cl-podio').replaceChildren(...palco.map(gradinoPodio));
  $('cl-podio').hidden = !righe.length;
  $('cl-resto').replaceChildren(
    ...righe.slice(3).map((r) => {
      const li = document.createElement('li');
      li.append(elemento('span', String(r.pos), 'pastiglia'));
      const chi = elemento('div', '', 'chi');
      chi.append(elemento('b', r.nome), r.squadra ? elemento('span', r.squadra, 'squadra') : '');
      const punti = elemento('div', '', 'punti');
      punti.append(elemento('b', String(r.totale)), elemento('span', dettaglio(r), 'nota'));
      li.append(chi, punti);
      return li;
    })
  );
  $('cl-vuota').hidden = !!righe.length;
}

// ── Schede «Operazione Capodanno» (a schermo in Le mie missioni, e da stampare per tutti) ──
const ICONE_MISSIONE = [
  // binocolo, fumetti, persone, trofeo: girano in quest'ordine come nella grafica di riferimento
  '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><circle cx="6.5" cy="15.5" r="4.3"/><circle cx="17.5" cy="15.5" r="4.3"/><path d="M3.5 13 6 4.5h3.2L10 12M20.5 13 18 4.5h-3.2L14 12M10 13.5h4"/></g></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 3h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8l-4 3.5V13H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path fill="none" stroke="currentColor" stroke-width="2" d="M18 8h3a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-1v3l-4-3h-5a2 2 0 0 1-2-2v-1"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="12" cy="7" r="3.6"/><circle cx="4.6" cy="9" r="2.6"/><circle cx="19.4" cy="9" r="2.6"/><path d="M5.5 21v-2.5A6.5 6.5 0 0 1 12 12a6.5 6.5 0 0 1 6.5 6.5V21Z"/><path d="M0 21v-1.8A4.6 4.6 0 0 1 4.6 14.6c.9 0 1.7.2 2.4.7A8 8 0 0 0 4 21Zm24 0v-1.8a4.6 4.6 0 0 0-4.6-4.6c-.9 0-1.7.2-2.4.7A8 8 0 0 1 20 21Z"/></g></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 2h12v2h4v3a5 5 0 0 1-4.3 4.95A6 6 0 0 1 13 15.9V18h3v2H8v-2h3v-2.1a6 6 0 0 1-4.7-3.95A5 5 0 0 1 2 7V4h4Zm0 4H4v1a3 3 0 0 0 2 2.83Zm12 0v3.83A3 3 0 0 0 20 7V6ZM6 21h12v1H6Z"/></svg>',
];
const ICONA_AGENTE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="12" cy="7" r="4.5"/><path d="M3 22v-2a7 7 0 0 1 7-7h4a7 7 0 0 1 7 7v2Z"/></g></svg>';
const ICONA_TESSERA =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 5h18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm5 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm-4 9h8a4 4 0 0 0-8 0Zm10-8v1.8h6V10Zm0 3.6v1.8h6v-1.8Z"/><path fill="currentColor" d="M9 2h6v4H9Z"/></svg>';

const STELLE = { FACILE: '★', MEDIA: '★★', DIFFICILE: '★★★' };
const conSvg = (classe, svg) => Object.assign(elemento('span', '', classe), { innerHTML: svg }); // svg: costanti del codice, mai testo degli utenti

// missioni: [{ titolo, descrizione, punti, completata }] (al massimo 4 per scheda)
function schedaAgente({ nome, id, missioni, mostraFatte = false }) {
  const s = elemento('article', '', 'agente');
  const testa = elemento('header', '', 'ag-testa');
  const logo = elemento('div', '', 'ag-logo');
  logo.append(Object.assign(document.createElement('img'), { src: 'logo.svg', alt: '', width: 96, height: 96 }));
  const titoli = elemento('div', '', 'ag-titoli');
  titoli.append(elemento('p', 'Operazione', 'ag-sopra'), elemento('p', 'Capodanno', 'ag-titolo'), elemento('p', 'Agenti sotto copertura', 'ag-sotto'));
  testa.append(logo, titoli, elemento('p', 'Top secret', 'ag-timbro'));

  const carta = elemento('div', '', 'ag-carta');
  const dati = elemento('div', '', 'ag-dati');
  const campo = (svg, etichetta, valore) => {
    const p = elemento('p', '', 'ag-campo');
    p.append(conSvg('ag-ic', svg), elemento('span', etichetta, 'ag-etichetta'), elemento('b', valore));
    return p;
  };
  const idCampo = campo(ICONA_TESSERA, 'ID agente:', id);
  idCampo.append(elemento('span', '', 'ag-barre')); // codice a barre decorativo
  dati.append(campo(ICONA_AGENTE, 'Nome in codice:', nome), idCampo);
  const griglia = elemento('div', '', 'ag-griglia');
  missioni.forEach((m, i) => {
    const livello = difficolta(m.titolo, m.punti);
    const box = elemento('section', '', `ag-missione ${livello ? 'liv-' + livello.toLowerCase() : ''}`);
    const h = elemento('header', '', 'ag-intestazione');
    const nomeMissione = elemento('h3', `Missione ${m.titolo}`);
    if (m.punti != null) nomeMissione.append(elemento('small', `${m.punti} pt`, 'ag-pt'));
    h.append(nomeMissione);
    if (livello) {
      const etichetta = elemento('span', '', 'ag-livello');
      etichetta.append(elemento('span', STELLE[livello], 'ag-stelle'), livello);
      h.append(etichetta);
    }
    const corpo = elemento('div', '', 'ag-corpo');
    const obiettivo = elemento('div', '', 'ag-obiettivo');
    obiettivo.append(elemento('b', 'Obiettivo:'), elemento('p', m.descrizione || m.titolo));
    const fatta = mostraFatte && m.completata;
    const casella = elemento('span', fatta ? '✓' : '', 'ag-casella');
    casella.setAttribute('role', 'img');
    casella.setAttribute('aria-label', fatta ? 'Completata' : 'Da fare');
    const spunta = elemento('div', '', 'ag-spunta');
    spunta.append(casella, elemento('span', 'Fatta', 'ag-fatta'));
    corpo.append(conSvg('ag-icona', ICONE_MISSIONE[i % ICONE_MISSIONE.length]), obiettivo, spunta);
    box.append(h, corpo);
    griglia.append(box);
  });
  carta.append(dati, griglia);
  const piede = elemento('footer', '', 'ag-piede');
  piede.append(elemento('span', 'Completa tutte le missioni'), elemento('span', 'e scrivi il tuo nome nella storia della serata'));
  s.append(testa, carta, piede);
  return s;
}

const MISSIONI_PER_SCHEDA = 4;

async function caricaMissioni() {
  await impostazioniPronte;
  const [mie, io] = await Promise.all([
    sb.from('assegnazioni').select('id, completata, missioni(titolo, descrizione, punti)').eq('user_id', utente.id).order('id').then(ok),
    sb.from('risposte').select('nome_cognome').eq('user_id', utente.id).maybeSingle().then(ok),
  ]);
  const missioni = mie.map((a) => ({ ...a.missioni, completata: a.completata }));
  $('mm-elenco').replaceChildren(
    ...(missioni.length
      ? aGruppi(missioni, MISSIONI_PER_SCHEDA).map((gruppo) =>
          schedaAgente({ nome: io?.nome_cognome ?? utente.email, id: idAgente(utente.id), missioni: gruppo, mostraFatte: true })
        )
      : [elemento('p', 'Per ora nessuna missione: torna più tardi!', 'nota')])
  );
}

// Carta da 5×7 cm: una missione per carta, 16 carte per foglio A4 verticale.
function cartaMissione({ nome, id, missione: m, i }) {
  const livello = difficolta(m.titolo, m.punti);
  const c = elemento('article', '', `carta-m ${livello ? 'liv-' + livello.toLowerCase() : ''}`);
  const testa = elemento('header', '', 'cm-testa');
  const logo = elemento('div', '', 'cm-logo');
  logo.append(Object.assign(document.createElement('img'), { src: 'logo.svg', alt: '', width: 48, height: 48 }));
  const titoli = elemento('div', '', 'cm-titoli');
  titoli.append(elemento('p', 'Operazione', 'cm-sopra'), elemento('p', 'Capodanno', 'cm-titolo'));
  testa.append(logo, titoli);
  const agente = elemento('div', '', 'cm-agente');
  agente.append(elemento('span', 'Agente'), elemento('b', nome), elemento('span', 'ID'), elemento('b', id));
  const fascia = elemento('div', '', 'cm-fascia');
  fascia.append(elemento('h3', `Missione ${m.titolo}`));
  if (livello) fascia.append(elemento('span', STELLE[livello], 'cm-stelle'));
  const obiettivo = elemento('div', '', 'cm-obiettivo');
  obiettivo.append(conSvg('cm-icona', ICONE_MISSIONE[i % ICONE_MISSIONE.length]), elemento('b', 'Obiettivo:'), elemento('p', m.descrizione || m.titolo));
  const piede = elemento('footer', '', 'cm-piede');
  piede.append(elemento('span', m.punti != null ? `${m.punti} pt` : '', 'cm-pt'), elemento('span', 'Top secret', 'cm-timbro'), elemento('span', 'Fatta', 'cm-fatta'), elemento('span', '', 'cm-casella'));
  c.append(testa, agente, fascia, obiettivo, piede);
  return c;
}
const CARTE_PER_FOGLIO = 16;

function missioniDi(p) {
  const perId = new Map(gestione.missioni.map((m) => [m.id, m]));
  return gestione.assegnazioni.filter((a) => a.user_id === p.user_id).map((a) => perId.get(a.missione_id)).filter(Boolean);
}
async function stampa(elementi) {
  if (!elementi.length) return avviso('Nessuno ha ancora missioni assegnate: assegnale prima di stampare.', true);
  $('stampa').replaceChildren(...elementi);
  document.body.classList.add('in-stampa');
  await Promise.all([...$('stampa').querySelectorAll('img')].map((i) => i.decode().catch(() => {}))); // senza attesa il logo esce vuoto
  print();
}
// Stampa: una pagina A4 orizzontale per ogni scheda (max 4 missioni), solo il contenitore #stampa.
$('stampa-schede').onclick = () =>
  stampa(gestione.persone.flatMap((p) =>
    aGruppi(missioniDi(p), MISSIONI_PER_SCHEDA).map((gruppo) => schedaAgente({ nome: p.nome_cognome, id: idAgente(p.user_id), missioni: gruppo }))
  ));
$('stampa-carte').onclick = () => {
  const carte = gestione.persone.flatMap((p) =>
    missioniDi(p).map((missione, i) => cartaMissione({ nome: p.nome_cognome, id: idAgente(p.user_id), missione, i }))
  );
  stampa(aGruppi(carte, CARTE_PER_FOGLIO).map((gruppo) => {
    const foglio = elemento('div', '', 'foglio-carte');
    foglio.append(...gruppo);
    return foglio;
  }));
};
// niente «afterprint»: su iPhone arriva subito, prima che il foglio sia pronto, e la stampa uscirebbe vuota.
// Le schede restano pronte (nascoste a schermo) finché si cambia pagina.
addEventListener('hashchange', () => {
  document.body.classList.remove('in-stampa');
  $('stampa').replaceChildren();
});

// ── Missioni: gestione degli organizzatori ─────────────────────────────────
let modificaId = null;
let gestione = { missioni: [], persone: [], assegnazioni: [] }; // ultimi dati letti: servono all'assegnazione automatica

function impostaModificaMissione(m) {
  const f = $('f-missione');
  modificaId = m?.id ?? null;
  f.titolo.value = m?.titolo ?? '';
  f.descrizione.value = m?.descrizione ?? '';
  f.punti.value = m?.punti ?? 1;
  $('gm-titolo-form').textContent = m ? 'Modifica missione' : 'Nuova missione';
  $('annulla-modifica').hidden = !m;
  if (m) f.titolo.focus();
}
$('annulla-modifica').onclick = () => impostaModificaMissione(null);

async function caricaGestione() {
  await impostazioniPronte;
  const [missioni, persone, assegnazioni] = await Promise.all([
    sb.from('missioni').select('*').order('id').then(ok),
    sb.from('risposte').select('user_id, nome_cognome').eq('stato', 'approvato').eq('partecipa', 'si').order('nome_cognome').then(ok),
    sb.from('assegnazioni').select('id, user_id, missione_id, completata').order('id').then(ok),
  ]);
  gestione = { missioni, persone, assegnazioni };
  $('gm-numero').textContent = `(${missioni.length})`;
  const perId = new Map(missioni.map((m) => [m.id, m]));

  // Un campo per ogni fascia di punti presente nel catalogo; i numeri già scritti restano.
  const scritti = Object.fromEntries([...$('auto-fasce').querySelectorAll('input')].map((i) => [i.name, i.value]));
  const fasce = [...new Set(missioni.map((m) => m.punti))].sort((a, b) => a - b);
  $('auto-fasce').replaceChildren(
    ...fasce.map((p) => {
      const l = elemento('label', `Da ${p} ${p === 1 ? 'punto' : 'punti'}`);
      l.append(Object.assign(document.createElement('input'), { name: `p${p}`, type: 'number', inputMode: 'numeric', min: 0, max: 50, step: 1, value: scritti[`p${p}`] ?? 0 }));
      return l;
    })
  );
  $('f-auto').hidden = !fasce.length || !persone.length;
  $('gm-stato').textContent = imp?.missioni_visibili
    ? 'Le missioni sono visibili ai partecipanti.'
    : 'Le missioni sono nascoste ai partecipanti: accendile da Impostazioni quando sono pronte.';

  const rigaMissione = (m) => {
    const testo = document.createElement('div');
    testo.append(elemento('b', m.titolo), elemento('p', m.descrizione, 'nota'));
    const azioni = document.createElement('div');
    azioni.className = 'riga-bottoni';
    azioni.append(
      bottone('Modifica', '', () => impostaModificaMissione(m)),
      bottone('Elimina', 'pericolo', () => {
        if (!confirm(`Eliminare «${m.titolo}»? Verrà tolta anche a chi l'ha assegnata.`)) return;
        prova(async () => {
          ok(await sb.from('missioni').delete().eq('id', m.id));
          if (modificaId === m.id) impostaModificaMissione(null);
          await caricaGestione();
        });
      })
    );
    const casella = Object.assign(document.createElement('input'), { type: 'checkbox', value: m.id, className: 'scelta-missione' });
    casella.setAttribute('aria-label', `Seleziona «${m.titolo}»`);
    casella.onchange = aggiornaSelezione;
    return riga([casella, testo, m.punti, azioni]);
  };
  // Sezioni per tipo dal codice del titolo (F01, M03, D02…); le sezioni aperte restano aperte quando si ricarica.
  const aperte = new Set([...$('gm-catalogo').querySelectorAll('details[open]')].map((d) => d.dataset.tipo));
  const tipoDi = (m) => m.titolo.match(/^([FMD])\d/i)?.[1].toUpperCase() ?? 'altre';
  const ordinate = [...missioni].sort((a, b) => a.titolo.localeCompare(b.titolo, 'it', { numeric: true }));
  const sezioni = [['F', 'Facili'], ['M', 'Medie'], ['D', 'Difficili'], ['altre', 'Altre']]
    .map(([tipo, nome]) => [tipo, nome, ordinate.filter((m) => tipoDi(m) === tipo)])
    .filter(([, , elenco]) => elenco.length);
  $('gm-catalogo').replaceChildren(
    ...(sezioni.length
      ? sezioni.map(([tipo, nome, elenco]) => {
          const d = Object.assign(document.createElement('details'), { className: 'sezione', open: aperte.has(tipo) });
          d.dataset.tipo = tipo;
          const sommario = document.createElement('summary');
          sommario.append(elemento('h3', `${nome} (${elenco.length})`));
          const tabella = elemento('div', '', 'tabella');
          const t = document.createElement('table');
          t.innerHTML = '<thead><tr><th><span class="sr">Seleziona</span></th><th>Missione</th><th>Punti</th><th><span class="sr">Azioni</span></th></tr></thead>';
          const corpo = document.createElement('tbody');
          corpo.append(...elenco.map(rigaMissione));
          t.append(corpo);
          tabella.append(t);
          d.append(sommario, tabella);
          return d;
        })
      : [elemento('p', 'Nessuna missione: creane una qui sopra.', 'nota')])
  );
  aggiornaSelezione();

  $('gm-persone').replaceChildren(
    ...(persone.length
      ? persone.map((p) => {
          const sue = assegnazioni.filter((a) => a.user_id === p.user_id);
          const scheda = elemento('article', '', 'scheda');
          const punti = puntiTotali(sue.map((a) => ({ completata: a.completata, punti: perId.get(a.missione_id)?.punti })));
          scheda.append(elemento('h3', p.nome_cognome), elemento('p', `${punti} punti`, 'nota'));
          const ul = elemento('ul', '', 'assegnate');
          for (const a of sue) {
            const m = perId.get(a.missione_id);
            const li = document.createElement('li');
            const etichetta = elemento('label', '', 'spunta');
            const casella = Object.assign(document.createElement('input'), { type: 'checkbox', checked: a.completata });
            casella.onchange = () =>
              prova(async () => {
                ok(await sb.from('assegnazioni').update({ completata: casella.checked }).eq('id', a.id));
                await caricaGestione();
              });
            etichetta.append(casella, elemento('span', `${m.titolo} (${m.punti} p.)`));
            const togli = bottone('✕', 'pericolo', () => {
              if (!confirm(`Togliere «${m.titolo}» a ${p.nome_cognome}?`)) return;
              prova(async () => {
                ok(await sb.from('assegnazioni').delete().eq('id', a.id));
                await caricaGestione();
              });
            });
            togli.setAttribute('aria-label', `Togli «${m.titolo}» a ${p.nome_cognome}`);
            li.append(etichetta, togli);
            ul.append(li);
          }
          scheda.append(ul);
          const libere = missioni.filter((m) => !sue.some((a) => a.missione_id === m.id));
          if (libere.length) {
            const scelta = document.createElement('select');
            scelta.setAttribute('aria-label', `Missione da assegnare a ${p.nome_cognome}`);
            scelta.append(new Option('Aggiungi missione…', ''), ...libere.map((m) => new Option(`${m.titolo} (${m.punti} p.)`, m.id)));
            const assegna = bottone('Assegna', '', () => {
              if (!scelta.value) return scelta.focus();
              prova(async () => {
                ok(await sb.from('assegnazioni').insert({ missione_id: Number(scelta.value), user_id: p.user_id }));
                await caricaGestione();
              });
            });
            const riga2 = elemento('div', '', 'riga-bottoni');
            riga2.append(scelta, assegna);
            scheda.append(riga2);
          }
          return scheda;
        })
      : [elemento('p', 'Nessun partecipante approvato con «Sì»: approvali dalla pagina Organizzatori.', 'nota')])
  );
}

// ── Cancellazione di più elementi insieme (missioni, bonus/malus) ──
// Caselle con classe `classe` e value = id; restituisce la funzione che aggiorna "Seleziona tutte" e il pulsante.
function selezioneMultipla(classe, idTutte, idElimina, elimina) {
  const caselle = () => [...document.querySelectorAll('.' + classe)];
  const scelte = () => caselle().filter((c) => c.checked).map((c) => Number(c.value));
  function aggiorna() {
    const tutte = caselle().length;
    const n = scelte().length;
    $(idElimina).disabled = !n;
    $(idElimina).textContent = n ? `Elimina selezionate (${n})` : 'Elimina selezionate';
    $(idTutte).checked = !!tutte && n === tutte;
    $(idTutte).indeterminate = n > 0 && n < tutte;
  }
  $(idTutte).onchange = (e) => {
    for (const c of caselle()) c.checked = e.target.checked;
    aggiorna();
  };
  $(idElimina).onclick = () => {
    const ids = scelte();
    if (ids.length) elimina(ids);
  };
  return aggiorna;
}
const aggiornaSelezione = selezioneMultipla('scelta-missione', 'seleziona-tutte', 'elimina-selezionate', (ids) => {
  if (!confirm(`Eliminare ${ids.length} missioni? Verranno tolte anche a chi le ha assegnate, con i loro punti. Non si torna indietro.`)) return;
  prova(async () => {
    ok(await sb.from('missioni').delete().in('id', ids));
    if (ids.includes(modificaId)) impostaModificaMissione(null);
    avviso(`${ids.length} missioni eliminate.`);
    await caricaGestione();
  });
});

$('f-auto').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const richieste = Object.fromEntries(
    [...f.querySelectorAll('#auto-fasce input')].filter((i) => Number(i.value) > 0).map((i) => [i.name.slice(1), Number(i.value)])
  );
  if (!Object.keys(richieste).length) return avviso('Scrivi quante missioni dare in almeno una fascia di punti.', true);
  const { nuove, mancanti } = assegnaBilanciate({ ...gestione, richieste });
  const avvisoMancanti = mancanti.map((m) => `missioni da ${m.punti} punti insufficienti per ${m.persone} persone`).join('; ');
  if (!nuove.length) return avviso(avvisoMancanti ? `Niente da aggiungere: ${avvisoMancanti}. Aggiungine al catalogo.` : 'Tutti hanno già le missioni richieste.', !!avvisoMancanti);
  const quante = new Set(nuove.map((n) => n.user_id)).size;
  if (!confirm(`Aggiungo ${nuove.length} missioni a ${quante} persone. Continuare?`)) return;
  prova(async () => {
    ok(await sb.from('assegnazioni').insert(nuove));
    avviso(`${nuove.length} missioni assegnate a ${quante} persone.` + (avvisoMancanti ? ` Attenzione: ${avvisoMancanti}, aggiungine al catalogo.` : ''), !!avvisoMancanti);
    await caricaGestione();
  }, f);
};

// ── Import missioni: elenco «F01 – testo» (o JSON) incollato o da file, con anteprima prima di salvare ──
let daImportare = [];

$('f-importa').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  prova(async () => {
    const testo = f.file.files[0] ? await f.file.files[0].text() : f.testo.value;
    if (!testo.trim()) throw new Error('Scegli un file o incolla l’elenco.');
    const { nuove, saltate, ignorate } = leggiMissioni(testo, gestione.missioni.map((m) => m.titolo));
    daImportare = nuove;
    const note = [
      saltate && `${saltate} già nel catalogo o ripetute`,
      ignorate && `${ignorate} righe ignorate perché non sono nel formato «F01 – testo»`,
    ].filter(Boolean);
    $('imp-titolo').textContent = `${nuove.length} missioni nuove` + (note.length ? ` (${note.join('; ')})` : '');
    $('imp-elenco').replaceChildren(...nuove.map((m) => elemento('li', `${m.titolo} (${m.punti} p.)${m.descrizione ? ' — ' + m.descrizione : ''}`)));
    $('imp-conferma').hidden = !nuove.length;
    $('imp-anteprima').hidden = false;
  }, f);
};

const chiudiImport = () => {
  daImportare = [];
  $('imp-anteprima').hidden = true;
  $('f-importa').reset();
};
$('imp-annulla').onclick = chiudiImport;
$('imp-conferma').onclick = () => {
  const b = $('imp-conferma');
  b.disabled = true;
  prova(async () => {
    try {
      ok(await sb.from('missioni').insert(daImportare));
      avviso(`${daImportare.length} missioni aggiunte al catalogo.`);
      chiudiImport();
      await caricaGestione();
    } finally {
      b.disabled = false;
    }
  });
};

$('f-missione').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const dati = { titolo: f.titolo.value.trim(), descrizione: f.descrizione.value.trim(), punti: Number(f.punti.value) };
  prova(async () => {
    if (modificaId) ok(await sb.from('missioni').update(dati).eq('id', modificaId));
    else ok(await sb.from('missioni').insert(dati));
    avviso(modificaId ? 'Missione aggiornata.' : 'Missione creata.');
    impostaModificaMissione(null);
    await caricaGestione();
  }, f);
};

// ── Foto ───────────────────────────────────────────────────────────────────
// Bucket privato "foto": nomi "<user_id>_<ora>.jpg", tutti nella stessa cartella. Il database decide chi vede.
const bucket = () => sb.storage.from('foto');
let nomiFoto = [];

function scaricaBlob(blob, nome) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nome });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function caricaFoto() {
  // shortcut: si vedono al massimo 1000 foto; oltre servirebbe sfogliare la lista a pagine.
  const elenco = ok(await bucket().list('', { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } }));
  nomiFoto = elenco.map((o) => o.name).filter((n) => n.endsWith('.jpg'));
  $('f-numero').textContent = `(${nomiFoto.length})`;
  $('scarica-tutte').hidden = !nomiFoto.length;
  if (!nomiFoto.length) return $('f-galleria').replaceChildren(elemento('li', 'Ancora nessuna foto: carica la prima!', 'nota'));
  const viste = ok(await bucket().createSignedUrls(nomiFoto, 3600));
  $('f-galleria').replaceChildren(
    ...nomiFoto.map((nome, i) => {
      const li = document.createElement('li');
      const apri = Object.assign(document.createElement('a'), { href: viste[i].signedUrl, target: '_blank', rel: 'noopener' });
      apri.append(Object.assign(document.createElement('img'), { src: viste[i].signedUrl, alt: `Foto ${i + 1}`, loading: 'lazy', decoding: 'async' }));
      const azioni = elemento('div', '', 'riga-bottoni');
      const scarica = Object.assign(elemento('a', 'Scarica', 'bottone piccolo secondario'), { href: viste[i].signedUrl + '&download=' }); // "&download=": Supabase risponde come allegato
      scarica.setAttribute('aria-label', `Scarica la foto ${i + 1}`);
      azioni.append(scarica);
      if (ruolo === 'organizzatore' || nome.startsWith(utente.id + '_')) {
        const togli = bottone('Elimina', 'pericolo', () => {
          if (!confirm('Eliminare questa foto per tutti?')) return;
          prova(async () => {
            ok(await bucket().remove([nome]));
            avviso('Foto eliminata.');
            await caricaFoto();
          });
        });
        togli.setAttribute('aria-label', `Elimina la foto ${i + 1}`);
        azioni.append(togli);
      }
      li.append(apri, azioni);
      return li;
    })
  );
}

// Rimpicciolisce e ricodifica in JPEG: così le foto pesano poco e perdono i dati EXIF (posizione GPS compresa).
async function rimpicciolisci(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const { larghezza, altezza } = dimensioniRidotte(img.width, img.height);
  const cv = Object.assign(document.createElement('canvas'), { width: larghezza, height: altezza });
  cv.getContext('2d').drawImage(img, 0, 0, larghezza, altezza);
  img.close();
  return new Promise((fatto, errore) => cv.toBlob((b) => (b ? fatto(b) : errore(new Error('Foto non leggibile.'))), 'image/jpeg', 0.85));
}

$('f-foto').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const file = [...f.file.files];
  prova(async () => {
    let fallite = 0;
    let causa = '';
    for (const [i, x] of file.entries()) {
      $('f-avanzamento').textContent = `Carico ${i + 1} di ${file.length}…`;
      let blob;
      try {
        blob = await rimpicciolisci(x);
      } catch (err) {
        fallite++;
        causa = `«${x.name}»: formato che questo browser non sa leggere.`;
        console.error(x.name, err);
        continue;
      }
      try {
        ok(await bucket().upload(`${utente.id}_${Date.now()}-${i}.jpg`, blob, { contentType: 'image/jpeg' }));
      } catch (err) {
        fallite++;
        causa = traduci(err);
        console.error(x.name, err);
      }
    }
    $('f-avanzamento').textContent = '';
    f.reset();
    if (fallite) avviso(`${file.length - fallite} caricate, ${fallite} non riuscite. ${causa}`, true);
    else avviso(file.length === 1 ? 'Foto caricata 📸' : `${file.length} foto caricate 📸`);
    await caricaFoto();
  }, f);
};

$('scarica-tutte').onclick = () => {
  const b = $('scarica-tutte');
  b.disabled = true;
  prova(async () => {
    try {
      const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3/+esm');
      const zip = new JSZip(); // senza compressione: i JPEG sono già compressi
      // shortcut: lo zip resta tutto in memoria; va bene per qualche centinaio di foto, oltre servirebbe uno zip a flusso.
      for (const [i, nome] of nomiFoto.entries()) {
        $('f-avanzamento').textContent = `Preparo lo zip: ${i + 1} di ${nomiFoto.length}…`;
        zip.file(`capodanno-${String(nomiFoto.length - i).padStart(4, '0')}.jpg`, ok(await bucket().download(nome)));
      }
      scaricaBlob(await zip.generateAsync({ type: 'blob' }), 'capodanno-foto.zip');
    } finally {
      $('f-avanzamento').textContent = '';
      b.disabled = false;
    }
  });
};

// ── FantaCapodanno ─────────────────────────────────────────────────────────
// Le regole (max 5, niente sé stessi, scadenze, catalogo segreto) le fa rispettare il database (06-fanta.sql);
// qui si guida solo la scelta e si mostra.
const MAX_SQUADRA = 5;
const passato = (iso) => !!iso && new Date() >= new Date(iso);
const conSegno = (n) => (n > 0 ? `+${n}` : String(n));

// Squadre: una riga per membro da fanta_squadre(), raggruppate in schede con il totale (capitano ×2).
function mostraSquadre(box, righe) {
  const perSquadra = new Map();
  for (const r of righe) {
    const k = `${r.giocatore}\u0000${r.squadra}`;
    perSquadra.set(k, [...(perSquadra.get(k) ?? []), r]);
  }
  box.replaceChildren(
    ...(perSquadra.size
      ? [...perSquadra.values()].map((membri) => {
          const totale = membri.reduce((t, m) => t + m.punti * (m.capitano ? 2 : 1), 0);
          const scheda = elemento('article', '', 'scheda');
          const ul = elemento('ul', '', 'fa-membri');
          ul.append(...membri.map((m) => elemento('li', `${m.membro}${m.capitano ? ' (capitano, ×2)' : ''} — ${m.punti} punti`)));
          scheda.append(elemento('h3', membri[0].squadra), elemento('p', `di ${membri[0].giocatore} · ${totale} punti`, 'nota'), ul);
          return scheda;
        })
      : [elemento('p', 'Ancora nessuna squadra.', 'nota')])
  );
}

// Errore della squadra accanto al pulsante Salva (l'avviso in alto si perde, specie su telefono).
function erroreSquadra(testo, campo) {
  $('fa-errore').textContent = testo;
  $('fa-errore').hidden = !testo;
  if (!testo) return;
  const dove = campo ?? $('fa-errore');
  dove.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  campo?.focus({ preventScroll: true });
}

function aggiornaScelta() {
  erroreSquadra('');
  const membri = [...$('fa-scelta').querySelectorAll('input[name="membro"]')];
  const n = membri.filter((c) => c.checked).length;
  for (const c of membri) {
    if (!c.checked) c.disabled = n >= MAX_SQUADRA;
    const cap = $('fa-scelta').querySelector(`input[name="capitano"][value="${c.value}"]`);
    cap.disabled = !c.checked;
    if (!c.checked) cap.checked = false;
  }
  $('fa-contatore').textContent = `(${n}/${MAX_SQUADRA})`;
}
$('fa-scelta').onchange = aggiornaScelta;
$('f-squadra').nome.oninput = () => erroreSquadra('');

async function caricaFanta() {
  await impostazioniPronte;
  const [invitati, mia, squadre] = await Promise.all([
    sb.rpc('fanta_invitati').then(ok),
    sb.rpc('fanta_mia_squadra').then(ok),
    sb.rpc('fanta_squadre').then(ok), // vuota finché le squadre non sono bloccate (organizzatori: sempre piena)
  ]);
  const bloccate = passato(imp?.fanta_scadenza_squadre);
  const gioco = invitati.some((i) => i.user_id === utente.id); // solo i confermati possono avere una squadra
  const stato = [
    bloccate
      ? 'Squadre bloccate: ora si vedono quelle di tutti.'
      : imp?.fanta_scadenza_squadre
        ? `Puoi creare e cambiare la squadra fino al ${data(imp.fanta_scadenza_squadre)}.`
        : 'Puoi creare e cambiare la squadra quando vuoi.',
    passato(imp?.fanta_fine_punti) ? 'Punti chiusi: la classifica è definitiva.' : '',
    gioco ? '' : 'Per giocare devi essere un partecipante confermato (approvato, con «Sì»).',
  ];
  $('fa-stato').textContent = stato.filter(Boolean).join(' ');

  const f = $('f-squadra');
  f.nome.value = mia[0]?.nome ?? '';
  const scelti = new Set(mia.map((r) => r.membro_id).filter(Boolean));
  const capitano = mia.find((r) => r.capitano)?.membro_id;
  const altri = invitati.filter((i) => i.user_id !== utente.id);
  $('fa-scelta').replaceChildren(
    ...(altri.length
      ? altri.map((i) => {
          const membro = Object.assign(document.createElement('input'), { type: 'checkbox', name: 'membro', value: i.user_id, checked: scelti.has(i.user_id) });
          const lm = elemento('label', '', 'spunta');
          lm.append(membro, elemento('span', i.nome));
          const cap = Object.assign(document.createElement('input'), { type: 'radio', name: 'capitano', value: i.user_id, checked: capitano === i.user_id });
          const lc = elemento('label', '', 'spunta capitano');
          lc.append(cap, elemento('span', 'Capitano'));
          cap.setAttribute('aria-label', `${i.nome} capitano`);
          const li = document.createElement('li');
          li.append(lm, lc);
          return li;
        })
      : [elemento('li', 'Ancora nessun altro partecipante confermato.', 'nota')])
  );
  aggiornaScelta();
  $('fa-campi').disabled = bloccate || !gioco;

  const perPunti = [...invitati].sort((a, b) => b.punti - a.punti || a.nome.localeCompare(b.nome, 'it'));
  $('fa-punti').replaceChildren(
    ...(perPunti.length ? perPunti.map((i) => elemento('li', `${i.nome} — ${i.punti} punti`)) : [elemento('li', 'Ancora nessun partecipante confermato.', 'nota')])
  );
  $('fa-squadre-box').hidden = !bloccate;
  if (bloccate) mostraSquadre($('fa-squadre'), squadre);
}

$('f-squadra').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.nome.value.trim()) return erroreSquadra('Scrivi il nome della squadra.', f.nome);
  const membri = [...f.querySelectorAll('input[name="membro"]:checked')].map((c) => c.value);
  const capitano = f.querySelector('input[name="capitano"]:checked')?.value;
  if (!membri.length) return erroreSquadra('Scegli almeno una persona per la squadra.', f.querySelector('input[name="membro"]:not(:disabled)'));
  if (!capitano) return erroreSquadra('Scegli il capitano tra i membri spuntati.', f.querySelector('input[name="capitano"]:not(:disabled)'));
  erroreSquadra('');
  prova(async () => {
    try {
      ok(await sb.rpc('fanta_salva_squadra', { p_nome: f.nome.value.trim(), p_membri: membri, p_capitano: capitano }));
    } catch (err) {
      return erroreSquadra(traduci(err));
    }
    avviso('Squadra salvata 🏆');
    await caricaFanta();
  }, f);
};

// ── FantaCapodanno: gestione degli organizzatori ──
let modificaVoceId = null;
let vociFanta = [];

function impostaModificaVoce(v) {
  const f = $('f-voce');
  modificaVoceId = v?.id ?? null;
  f.testo.value = v?.testo ?? '';
  f.punti.value = v?.punti ?? 10;
  $('gf-titolo-form').textContent = v ? 'Modifica bonus o malus' : 'Nuovo bonus o malus';
  $('gf-annulla-modifica').hidden = !v;
  if (v) f.testo.focus();
}
$('gf-annulla-modifica').onclick = () => impostaModificaVoce(null);

const aggiornaSelezioneVoci = selezioneMultipla('scelta-voce', 'gf-seleziona-tutte', 'gf-elimina-selezionate', (ids) => {
  if (!confirm(`Eliminare ${ids.length} bonus/malus? Verranno tolti anche a chi li ha ricevuti, con i loro punti. Non si torna indietro.`)) return;
  prova(async () => {
    ok(await sb.from('fanta_voci').delete().in('id', ids));
    if (ids.includes(modificaVoceId)) impostaModificaVoce(null);
    avviso(`${ids.length} bonus/malus eliminati.`);
    await caricaGestioneFanta();
  });
});

async function caricaGestioneFanta() {
  await impostazioniPronte;
  const [voci, dati, invitati, squadre] = await Promise.all([
    sb.from('fanta_voci').select('*').order('punti', { ascending: false }).order('testo').then(ok),
    sb.from('fanta_punti').select('id, voce_id, user_id').order('id').then(ok),
    sb.rpc('fanta_invitati').then(ok),
    sb.rpc('fanta_squadre').then(ok),
  ]);
  vociFanta = voci;
  const chiusi = passato(imp?.fanta_fine_punti);
  $('gf-stato').textContent = [
    imp?.fanta_visibile ? 'Il FantaCapodanno è visibile ai partecipanti.' : 'Il FantaCapodanno è nascosto: accendilo da Impostazioni quando è pronto.',
    imp?.fanta_scadenza_squadre ? `Squadre ${passato(imp.fanta_scadenza_squadre) ? 'bloccate dal' : 'modificabili fino al'} ${data(imp.fanta_scadenza_squadre)}.` : 'Squadre senza scadenza.',
    chiusi ? 'Punti chiusi: classifica definitiva.' : imp?.fanta_fine_punti ? `Punti aperti fino al ${data(imp.fanta_fine_punti)}.` : 'Punti aperti, senza limite.',
  ].join(' ');

  $('gf-numero').textContent = `(${voci.length})`;
  $('gf-catalogo').replaceChildren(
    ...(voci.length
      ? voci.map((v) => {
          const casella = Object.assign(document.createElement('input'), { type: 'checkbox', value: v.id, className: 'scelta-voce' });
          casella.setAttribute('aria-label', `Seleziona «${v.testo}»`);
          casella.onchange = aggiornaSelezioneVoci;
          const azioni = elemento('div', '', 'riga-bottoni');
          azioni.append(
            bottone('Modifica', '', () => impostaModificaVoce(v)),
            bottone('Elimina', 'pericolo', () => {
              if (!confirm(`Eliminare «${v.testo}»? Verrà tolto anche a chi l'ha ricevuto.`)) return;
              prova(async () => {
                ok(await sb.from('fanta_voci').delete().eq('id', v.id));
                if (modificaVoceId === v.id) impostaModificaVoce(null);
                await caricaGestioneFanta();
              });
            })
          );
          return riga([casella, v.testo, conSegno(v.punti), azioni]);
        })
      : [riga(['', 'Nessun bonus o malus: aggiungili qui sopra.', '', ''])])
  );
  aggiornaSelezioneVoci();

  const perId = new Map(voci.map((v) => [v.id, v]));
  $('gf-persone').replaceChildren(
    ...(invitati.length
      ? invitati.map((p) => {
          const sue = dati.filter((d) => d.user_id === p.user_id);
          const scheda = elemento('article', '', 'scheda');
          scheda.append(elemento('h3', p.nome), elemento('p', `${p.punti} punti`, 'nota'));
          const ul = elemento('ul', '', 'assegnate');
          for (const d of sue) {
            const v = perId.get(d.voce_id);
            const li = document.createElement('li');
            const togli = bottone('✕', 'pericolo', () => {
              if (!confirm(`Togliere «${v.testo}» a ${p.nome}?`)) return;
              prova(async () => {
                ok(await sb.from('fanta_punti').delete().eq('id', d.id));
                await caricaGestioneFanta();
              });
            });
            togli.setAttribute('aria-label', `Togli «${v.testo}» a ${p.nome}`);
            togli.disabled = chiusi;
            li.append(elemento('span', `${v.testo} (${conSegno(v.punti)})`), togli);
            ul.append(li);
          }
          scheda.append(ul);
          const libere = voci.filter((v) => !sue.some((d) => d.voce_id === v.id));
          if (libere.length && !chiusi) {
            const scelta = document.createElement('select');
            scelta.setAttribute('aria-label', `Bonus o malus da dare a ${p.nome}`);
            scelta.append(new Option('Scegli bonus o malus…', ''), ...libere.map((v) => new Option(`${v.testo} (${conSegno(v.punti)})`, v.id)));
            const dai = bottone('Dai', '', () => {
              if (!scelta.value) return scelta.focus();
              prova(async () => {
                ok(await sb.from('fanta_punti').insert({ voce_id: Number(scelta.value), user_id: p.user_id }));
                await caricaGestioneFanta();
              });
            });
            const riga2 = elemento('div', '', 'riga-bottoni');
            riga2.append(scelta, dai);
            scheda.append(riga2);
          }
          return scheda;
        })
      : [elemento('p', 'Nessun partecipante confermato: approvali dalla pagina Organizzatori.', 'nota')])
  );
  mostraSquadre($('gf-squadre'), squadre);
}

$('f-voce').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const dati = { testo: f.testo.value.trim(), punti: Number(f.punti.value) };
  prova(async () => {
    if (modificaVoceId) ok(await sb.from('fanta_voci').update(dati).eq('id', modificaVoceId));
    else ok(await sb.from('fanta_voci').insert(dati));
    avviso(modificaVoceId ? 'Bonus/malus aggiornato.' : 'Bonus/malus aggiunto.');
    impostaModificaVoce(null);
    await caricaGestioneFanta();
  }, f);
};

let vociDaImportare = [];
$('f-importa-voci').onsubmit = (e) => {
  e.preventDefault();
  const f = e.target;
  prova(async () => {
    const testo = f.file.files[0] ? await f.file.files[0].text() : f.testo.value;
    if (!testo.trim()) throw new Error('Scegli un file o incolla l’elenco.');
    const { nuove, saltate, ignorate } = leggiVoci(testo, vociFanta.map((v) => v.testo));
    vociDaImportare = nuove;
    const note = [saltate && `${saltate} già nel catalogo o ripetute`, ignorate && `${ignorate} righe ignorate perché senza punti alla fine`].filter(Boolean);
    $('gf-imp-titolo').textContent = `${nuove.length} bonus/malus nuovi` + (note.length ? ` (${note.join('; ')})` : '');
    $('gf-imp-elenco').replaceChildren(...nuove.map((v) => elemento('li', `${v.testo} (${conSegno(v.punti)})`)));
    $('gf-imp-conferma').hidden = !nuove.length;
    $('gf-anteprima').hidden = false;
  }, f);
};
const chiudiImportVoci = () => {
  vociDaImportare = [];
  $('gf-anteprima').hidden = true;
  $('f-importa-voci').reset();
};
$('gf-imp-annulla').onclick = chiudiImportVoci;
$('gf-imp-conferma').onclick = () => {
  const b = $('gf-imp-conferma');
  b.disabled = true;
  prova(async () => {
    try {
      ok(await sb.from('fanta_voci').insert(vociDaImportare));
      avviso(`${vociDaImportare.length} bonus/malus aggiunti al catalogo.`);
      chiudiImportVoci();
      await caricaGestioneFanta();
    } finally {
      b.disabled = false;
    }
  });
};

// ── Fuochi d'artificio (leggeri, spenti con "riduci movimento") ────────────
(function fuochi() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = $('fuochi');
  const ctx = cv.getContext('2d');
  const scintille = [];
  const colori = ['#f5d27a', '#ffffff', '#e8b64c', '#ffe9a8'];
  const adatta = () => {
    cv.width = innerWidth;
    cv.height = innerHeight;
  };
  adatta();
  addEventListener('resize', adatta);
  let ultimo = 0;
  let attesa = 0; // pausa casuale tra un fuoco e l'altro
  function giro(t) {
    if (attivi && t - ultimo > attesa) {
      ultimo = t;
      attesa = 400 + Math.random() * 300;
      const x = cv.width * (0.15 + Math.random() * 0.7);
      const y = cv.height * (0.1 + Math.random() * 0.35);
      const colore = colori[Math.floor(Math.random() * colori.length)];
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const v = 1 + Math.random() * 2;
        scintille.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vita: 1, colore });
      }
    }
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (let i = scintille.length - 1; i >= 0; i--) {
      const s = scintille[i];
      s.x += s.vx;
      s.y += s.vy;
      s.vy += 0.02;
      s.vita -= 0.012;
      if (s.vita <= 0) {
        scintille.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = s.vita;
      ctx.fillStyle = s.colore;
      ctx.fillRect(s.x, s.y, 2, 2);
    }
    if (attivi || scintille.length) requestAnimationFrame(giro);
    else ctx.clearRect(0, 0, cv.width, cv.height);
  }
  let attivi = true;
  const bottone = $('ferma-fuochi');
  bottone.hidden = false;
  bottone.onclick = () => {
    attivi = !attivi;
    bottone.textContent = attivi ? 'Ferma fuochi' : 'Riprendi fuochi';
    if (attivi && !scintille.length) requestAnimationFrame(giro);
  };
  requestAnimationFrame(giro);
})();
