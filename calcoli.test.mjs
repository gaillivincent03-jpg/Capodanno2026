import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEZZANOTTE, tempoMancante, quotaPerPersona, modificheAperte, conteggi, csv, puntiTotali, leggiCoordinate, dimensioniRidotte, assegnaBilanciate, leggiMissioni, leggiVoci, posizioni, idAgente, difficolta, aGruppi } from './calcoli.js';

test('conto alla rovescia', () => {
  const t = tempoMancante(MEZZANOTTE, new Date('2026-12-30T22:58:57+01:00'));
  assert.deepEqual(t, { finito: false, giorni: 1, ore: 1, minuti: 1, secondi: 3 });
  assert.equal(tempoMancante(MEZZANOTTE, new Date('2027-01-01T00:00:00+01:00')).finito, true);
  assert.equal(MEZZANOTTE.toISOString(), '2026-12-31T23:00:00.000Z');
});

test('quota', () => {
  assert.equal(quotaPerPersona(100, 3), 33.34);
  assert.equal(quotaPerPersona('250.00', 10), 25);
  assert.equal(quotaPerPersona(null, 10), null);
  assert.equal(quotaPerPersona(100, 0), null);
  assert.equal(quotaPerPersona('35.50', 0, true), 35.5);
  assert.equal(quotaPerPersona(null, 10, true), null);
});

test('modifiche aperte', () => {
  const ora = new Date('2026-12-20T12:00:00Z');
  assert.equal(modificheAperte({ iscrizioni_aperte: true, scadenza_modifiche: null }, ora), true);
  assert.equal(modificheAperte({ iscrizioni_aperte: false, scadenza_modifiche: null }, ora), false);
  assert.equal(modificheAperte({ iscrizioni_aperte: true, scadenza_modifiche: '2026-12-20T11:00:00Z' }, ora), false);
  assert.equal(modificheAperte({ iscrizioni_aperte: true, scadenza_modifiche: '2026-12-21T00:00:00Z' }, ora), true);
  assert.equal(modificheAperte(null, ora), false);
});

test('conteggi: i Sì contano solo se approvati, i rifiutati mai', () => {
  const r = [
    { partecipa: 'si', stato: 'approvato' },
    { partecipa: 'si', stato: 'in_attesa' },
    { partecipa: 'si', stato: 'rifiutato' },
    { partecipa: 'saluto', stato: 'in_attesa' },
    { partecipa: 'no', stato: 'approvato' },
  ];
  assert.deepEqual(conteggi(r), { si: 1, attesa: 2, no: 1, saluto: 1 });
});

test('coordinate', () => {
  assert.deepEqual(leggiCoordinate('41.902782, 12.496366'), { latitudine: 41.902782, longitudine: 12.496366 });
  assert.deepEqual(leggiCoordinate('-33.9 151.2'), { latitudine: -33.9, longitudine: 151.2 });
  assert.deepEqual(leggiCoordinate('  '), { latitudine: null, longitudine: null });
  assert.throws(() => leggiCoordinate('nome di un posto'));
  assert.throws(() => leggiCoordinate('95, 10'));
});

test('punti solo delle missioni completate', () => {
  assert.equal(puntiTotali([{ completata: true, punti: 3 }, { completata: false, punti: 5 }, { completata: true, punti: undefined }]), 3);
  assert.equal(puntiTotali([]), 0);
});

test('csv sicuro per Excel', () => {
  assert.equal(csv([['a', 'b;c'], ['=1+1', 'x"y']]), '﻿a;"b;c"\r\n\'=1+1;"x""y"');
});

test('foto rimpicciolite col lato lungo a 2000', () => {
  assert.deepEqual(dimensioniRidotte(4032, 3024), { larghezza: 2000, altezza: 1500 });
  assert.deepEqual(dimensioniRidotte(3024, 4032), { larghezza: 1500, altezza: 2000 });
  assert.deepEqual(dimensioniRidotte(800, 600), { larghezza: 800, altezza: 600 });
});

test('assegnazione automatica bilanciata e a completamento', () => {
  let seme = 1;
  const casuale = () => ((seme = (seme * 16807) % 2147483647) / 2147483647); // ripetibile
  const persone = ['a', 'b', 'c', 'd', 'e'].map((user_id) => ({ user_id }));
  const missioni = [
    { id: 1, punti: 1 }, { id: 2, punti: 1 }, { id: 3, punti: 1 }, { id: 4, punti: 1 },
    { id: 5, punti: 2 }, { id: 6, punti: 2 },
    { id: 7, punti: 3 },
  ];
  const gia = [{ user_id: 'a', missione_id: 1 }];
  const { nuove, mancanti } = assegnaBilanciate({ persone, missioni, assegnazioni: gia, richieste: { 1: 2, 2: 1, 3: 2 }, casuale });
  const tutte = [...gia, ...nuove];
  for (const { user_id } of persone) {
    const mie = tutte.filter((x) => x.user_id === user_id).map((x) => missioni.find((m) => m.id === x.missione_id));
    assert.equal(new Set(mie.map((m) => m.id)).size, mie.length, 'mai due volte la stessa');
    assert.equal(mie.filter((m) => m.punti === 1).length, 2);
    assert.equal(mie.filter((m) => m.punti === 2).length, 1);
    assert.equal(mie.filter((m) => m.punti === 3).length, 1); // ce n'è una sola
  }
  assert.equal(nuove.filter((x) => x.user_id === 'a' && x.missione_id === 1).length, 0, 'tiene quelle che ha');
  const usi = (ids) => ids.map((id) => tutte.filter((x) => x.missione_id === id).length);
  const u1 = usi([1, 2, 3, 4]);
  assert.ok(Math.max(...u1) - Math.min(...u1) <= 1, `bilanciate: ${u1}`);
  assert.deepEqual(mancanti, [{ punti: 3, persone: 5 }]);
  const ancora = assegnaBilanciate({ persone, missioni, assegnazioni: tutte, richieste: { 1: 2, 2: 1 }, casuale });
  assert.deepEqual(ancora.nuove, [], 'ripremere non aggiunge niente');
});

test('missioni da JSON', () => {
  const risposta = 'Ecco:\n```json\n[{"titolo":"Brinda con 3 sconosciuti","descrizione":"","punti":2},{"titolo":"Balla","punti":1},{"titolo":"balla"}]\n```';
  assert.deepEqual(leggiMissioni(risposta, ['Brinda con 3 sconosciuti']), { nuove: [{ titolo: 'Balla', descrizione: '', punti: 1 }], saltate: 2, ignorate: 0 });
  assert.equal(leggiMissioni('{"missioni":[{"titolo":"X"}]}').nuove[0].punti, 1);
  assert.throws(() => leggiMissioni('ciao'), /Non trovo/);
  assert.throws(() => leggiMissioni('[{"titolo":"X","punti":1.5}]'), /intero/);
  assert.throws(() => leggiMissioni('[{"descrizione":"senza titolo"}]'), /titolo mancante/);
});

test('punti dal codice della missione se mancano', () => {
  const { nuove } = leggiMissioni('[{"titolo":"F01"},{"titolo":"m03"},{"titolo":"D02"},{"titolo":"D04","punti":5},{"titolo":"Balla"}]');
  assert.deepEqual(nuove.map((m) => m.punti), [10, 20, 30, 5, 1]);
});

test('missioni da elenco «F01 – testo»', () => {
  const testo = 'FACILI\nF01 – Fai dire a qualcuno la parola «ananas».\n\nm03 - Canta: almeno una strofa.\nD02—Convinci qualcuno.\nF01 – doppione\nF4 testo senza trattino';
  const { nuove, saltate, ignorate } = leggiMissioni(testo, []);
  assert.deepEqual(nuove, [
    { titolo: 'F01', descrizione: 'Fai dire a qualcuno la parola «ananas».', punti: 10 },
    { titolo: 'M03', descrizione: 'Canta: almeno una strofa.', punti: 20 },
    { titolo: 'D02', descrizione: 'Convinci qualcuno.', punti: 30 },
  ]);
  assert.equal(saltate, 1);
  assert.equal(ignorate, 2); // "FACILI" e la riga senza trattino
});

test('bonus e malus da elenco', () => {
  const testo = 'BONUS\nBrinda con il barista: +10\nRompe un bicchiere -5\nBalla sul tavolo – +3\nCanta con 2 amici: 15 punti\nMalus col meno vero −7\nbrinda con il barista: +1\nSenza punti\nFai 3 brindisi';
  const { nuove, saltate, ignorate } = leggiVoci(testo, ['Canta con 2 amici']);
  assert.deepEqual(nuove, [
    { testo: 'Brinda con il barista', punti: 10 },
    { testo: 'Rompe un bicchiere', punti: -5 },
    { testo: 'Balla sul tavolo', punti: 3 },
    { testo: 'Malus col meno vero', punti: -7 },
  ]);
  assert.equal(saltate, 2); // già nel catalogo + ripetuta
  assert.equal(ignorate, 3); // "BONUS", "Senza punti", "Fai 3 brindisi" (numero non in fondo)
});

test('posizioni con pari merito', () => {
  const r = posizioni([{ totale: 50 }, { totale: 50 }, { totale: 30 }, { totale: 20 }, { totale: 20 }, { totale: 5 }]);
  assert.deepEqual(r.map((x) => x.pos), [1, 1, 3, 4, 4, 6]);
  assert.deepEqual(posizioni([]), []);
});

test('schede agente: id, difficoltà e gruppi da 4', () => {
  const id = '3f2a9c10-1111-2222-3333-444455556666';
  assert.match(idAgente(id), /^AG-\d{4}$/);
  assert.equal(idAgente(id), idAgente(id));
  assert.equal(idAgente(id), `AG-${String(0x3f2a9c10 % 10000).padStart(4, '0')}`);
  assert.equal(difficolta('F64', 10), 'FACILE');
  assert.equal(difficolta('m03', 1), 'MEDIA');
  assert.equal(difficolta('D02'), 'DIFFICILE');
  assert.equal(difficolta('Balla', 20), 'MEDIA');
  assert.equal(difficolta('Balla', 7), '');
  assert.deepEqual(aGruppi([1, 2, 3, 4, 5, 6], 4), [[1, 2, 3, 4], [5, 6]]);
  assert.deepEqual(aGruppi([], 4), []);
});
