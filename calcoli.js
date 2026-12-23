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
