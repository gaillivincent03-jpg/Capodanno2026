// Funzioni pure, senza Supabase né DOM: testate in calcoli.test.mjs.

export const MEZZANOTTE = new Date('2027-01-01T00:00:00+01:00'); // ora di Roma

export function tempoMancante(target, adesso) {
  const ms = target - adesso;
  if (ms <= 0) return { finito: true, giorni: 0, ore: 0, minuti: 0, secondi: 0 };
  const s = Math.floor(ms / 1000);
  return {
    finito: false,
    giorni: Math.floor(s / 86400),
    ore: Math.floor((s % 86400) / 3600),
    minuti: Math.floor((s % 3600) / 60),
    secondi: s % 60,
  };
}

// fissa = true: l'importo è già la quota a persona.
export function quotaPerPersona(costoTotale, partecipanti, fissa = false) {
  if (costoTotale == null) return null;
  if (fissa) return Number(costoTotale);
  if (!(partecipanti > 0)) return null;
  return Math.ceil((Number(costoTotale) / partecipanti) * 100) / 100; // arrotonda per eccesso al centesimo
}

export function modificheAperte(imp, adesso) {
  if (!imp?.iscrizioni_aperte) return false;
  return !imp.scadenza_modifiche || adesso < new Date(imp.scadenza_modifiche);
}

// "si" conta solo gli approvati (è la base della quota); i rifiutati non contano da nessuna parte.
export function conteggi(risposte) {
  const c = { si: 0, attesa: 0, no: 0, saluto: 0 };
  for (const r of risposte) {
    if (r.stato === 'rifiutato') continue;
    if (r.stato === 'in_attesa') c.attesa++;
    if (r.partecipa !== 'si' || r.stato === 'approvato') c[r.partecipa]++;
  }
  return c;
}

// "41.9, 12.5" → { latitudine, longitudine }; vuoto → entrambi null; formato sbagliato → errore.
export function leggiCoordinate(testo) {
  const t = (testo ?? '').trim();
  if (!t) return { latitudine: null, longitudine: null };
  const m = t.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  const [la, lo] = m ? [Number(m[1]), Number(m[2])] : [NaN, NaN];
  if (!(Math.abs(la) <= 90 && Math.abs(lo) <= 180)) throw new Error('Coordinate non valide: scrivile come «41.902782, 12.496366».');
  return { latitudine: la, longitudine: lo };
}

export function puntiTotali(assegnazioni) {
  return assegnazioni.reduce((tot, a) => tot + (a.completata ? Number(a.punti) || 0 : 0), 0);
}

// CSV per Excel in italiano: separatore ";", BOM, e niente formule (=, +, -, @) eseguite all'apertura.
export function csv(righe) {
  const cella = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[;"\n\r]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  };
  return '﻿' + righe.map((r) => r.map(cella).join(';')).join('\r\n');
}

// Rimpicciolisce mantenendo le proporzioni: il lato lungo non supera `max` (le foto piccole restano uguali).
export function dimensioniRidotte(larghezza, altezza, max = 2000) {
  const k = Math.min(1, max / Math.max(larghezza, altezza));
  return { larghezza: Math.round(larghezza * k), altezza: Math.round(altezza * k) };
}

// Assegnazione automatica "a completamento" e bilanciata: per ogni fascia di punti ognuno arriva a
// `richieste[punti]` missioni; tra le candidate vince la meno usata (a parità, a caso). Mai due volte la stessa a una persona.
export function assegnaBilanciate({ persone, missioni, assegnazioni, richieste, casuale = Math.random }) {
  const usi = new Map(missioni.map((m) => [m.id, 0]));
  const sue = new Map(persone.map((p) => [p.user_id, new Set()]));
  for (const a of assegnazioni) {
    if (usi.has(a.missione_id)) usi.set(a.missione_id, usi.get(a.missione_id) + 1);
    sue.get(a.user_id)?.add(a.missione_id);
  }
  const nuove = [];
  const mancanti = [];
  for (const [punti, quante] of Object.entries(richieste)) {
    const fascia = missioni.filter((m) => m.punti === Number(punti));
    let senza = 0;
    const ordine = persone.map((p) => [casuale(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
    for (const p of ordine) {
      const mie = sue.get(p.user_id);
      const bisogno = quante - fascia.filter((m) => mie.has(m.id)).length;
      if (bisogno <= 0) continue;
      const scelte = fascia
        .filter((m) => !mie.has(m.id))
        .map((m) => [usi.get(m.id), casuale(), m])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .slice(0, bisogno)
        .map(([, , m]) => m);
      if (scelte.length < bisogno) senza++;
      for (const m of scelte) {
        nuove.push({ user_id: p.user_id, missione_id: m.id });
        mie.add(m.id);
        usi.set(m.id, usi.get(m.id) + 1);
      }
    }
    if (senza) mancanti.push({ punti: Number(punti), persone: senza });
  }
  return { nuove, mancanti };
}

// Missioni da un elenco "F01 – testo" (una per riga; le altre righe, es. titoletti, si ignorano)
// oppure da un JSON [ {titolo, descrizione, punti} ] / { "missioni": [ … ] }. Salta i titoli già nel catalogo o ripetuti.
// Senza "punti", li ricava dal codice: F01 facile = 10, M03 medio = 20, D02 difficile = 30.
const PUNTI_CODICE = { F: 10, M: 20, D: 30 };
const RIGA_MISSIONE = /^\s*([FMD]\d+)\s*[–—:.-]\s*(.+?)\s*$/i;
function elencoDaJson(t) {
  const inizio = t.search(/[[{]/);
  const fine = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  if (inizio < 0 || fine <= inizio) throw new Error('Non trovo missioni: scrivile una per riga come «F01 – testo».');
  let dati;
  try {
    dati = JSON.parse(t.slice(inizio, fine + 1));
  } catch {
    throw new Error('Il JSON non è valido: controlla di aver copiato tutto.');
  }
  const elenco = Array.isArray(dati) ? dati : dati?.missioni;
  if (!Array.isArray(elenco)) throw new Error('Il JSON deve essere una lista di missioni.');
  return elenco;
}
export function leggiMissioni(testo, esistenti = []) {
  const righe = String(testo ?? '').split(/\r?\n/).filter((r) => r.trim());
  const trovate = righe.map((r) => r.match(RIGA_MISSIONE)).filter(Boolean);
  const ignorate = trovate.length ? righe.length - trovate.length : 0;
  const elenco = trovate.length
    ? trovate.map(([, codice, descrizione]) => ({ titolo: codice.toUpperCase(), descrizione }))
    : elencoDaJson(String(testo ?? ''));
  const visti = new Set(esistenti.map((s) => s.trim().toLowerCase()));
  const nuove = [];
  let saltate = 0;
  elenco.forEach((m, i) => {
    const titolo = String(m?.titolo ?? '').trim();
    const descrizione = String(m?.descrizione ?? '').trim();
    const punti = Number(m?.punti ?? PUNTI_CODICE[titolo.match(/^([FMD])\d/i)?.[1].toUpperCase()] ?? 1);
    if (!titolo || titolo.length > 150) throw new Error(`Missione ${i + 1}: titolo mancante o più lungo di 150 caratteri.`);
    if (descrizione.length > 2000) throw new Error(`«${titolo}»: descrizione più lunga di 2000 caratteri.`);
    if (!Number.isInteger(punti) || punti < 0 || punti > 1000) throw new Error(`«${titolo}»: i punti devono essere un numero intero da 0 a 1000.`);
    if (visti.has(titolo.toLowerCase())) return saltate++;
    visti.add(titolo.toLowerCase());
    nuove.push({ titolo, descrizione, punti });
  });
  return { nuove, saltate, ignorate };
}

// Bonus/malus del FantaCapodanno da un elenco, una voce per riga, con i punti alla fine:
// "Brinda con il barista: +10", "Rompe un bicchiere -5", "Balla sul tavolo – +3". Salta le voci già nel catalogo o ripetute.
const RIGA_VOCE = /^\s*(.+?)\s*(?::\s*([+\-−]?\d+)|\s([+\-−]\d+))\s*(?:punti|pt|p)?\.?\s*$/i;
export function leggiVoci(testo, esistenti = []) {
  const righe = String(testo ?? '').split(/\r?\n/).filter((r) => r.trim());
  const visti = new Set(esistenti.map((s) => s.trim().toLowerCase()));
  const nuove = [];
  let saltate = 0;
  let ignorate = 0;
  for (const r of righe) {
    const m = r.match(RIGA_VOCE);
    const voce = m?.[1].replace(/[\s:–—-]+$/, '').trim();
    const punti = m && Number((m[2] ?? m[3]).replace('−', '-'));
    if (!voce || voce.length > 200 || !Number.isInteger(punti) || Math.abs(punti) > 1000) {
      ignorate++;
      continue;
    }
    if (visti.has(voce.toLowerCase())) {
      saltate++;
      continue;
    }
    visti.add(voce.toLowerCase());
    nuove.push({ testo: voce, punti });
  }
  return { nuove, saltate, ignorate };
}

// Posizioni con i pari merito (1, 1, 3…): stesso totale = stessa posizione. Le righe arrivano già ordinate per totale.
export function posizioni(righe) {
  let pos = 0;
  return righe.map((r, i) => {
    if (i === 0 || righe[i - 1].totale !== r.totale) pos = i + 1;
    return { ...r, pos };
  });
}

// ── Schede «Operazione Capodanno» ──
// ID agente fisso ricavato dall'id dell'utente (uguale su carta e sul telefono). Decorativo: rari doppioni possibili.
export function idAgente(userId) {
  const n = parseInt(String(userId ?? '').replace(/-/g, '').slice(0, 8), 16) || 0;
  return `AG-${String(n % 10000).padStart(4, '0')}`;
}
// Difficoltà dal codice del titolo (F/M/D), altrimenti dai punti (10/20/30); '' se non si capisce.
export function difficolta(titolo, punti) {
  const lettera = String(titolo ?? '').match(/^([FMD])\d/i)?.[1].toUpperCase();
  return { F: 'FACILE', M: 'MEDIA', D: 'DIFFICILE' }[lettera] ?? { 10: 'FACILE', 20: 'MEDIA', 30: 'DIFFICILE' }[punti] ?? '';
}
// Divide un elenco in blocchi da `n` (una scheda per blocco).
export function aGruppi(elenco, n) {
  const gruppi = [];
  for (let i = 0; i < elenco.length; i += n) gruppi.push(elenco.slice(i, i + n));
  return gruppi;
}
