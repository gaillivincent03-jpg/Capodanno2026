import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEZZANOTTE, tempoMancante, quotaPerPersona, modificheAperte, conteggi, csv, puntiTotali, leggiCoordinate, dimensioniRidotte } from './calcoli.js';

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
