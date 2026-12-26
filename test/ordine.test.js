import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ordina, sposta } from '../src/ordine.js';

const m = ['P3a','C2a','J1','C1a','C13a','Q3a'];

test('ordine per seme e per valore, matte in fondo', () => {
  assert.deepEqual(ordina(m,'seme'), ['C13a','C1a','Q3a','P3a','C2a','J1']);
  assert.deepEqual(ordina(m,'valore'), ['Q3a','P3a','C13a','C1a','C2a','J1']);
});

test('ordine manuale: segue il salvato, le nuove in fondo', () => {
  assert.deepEqual(ordina(['C3a','C4a','C9a'],'mano',['C9a','F5a','C3a']), ['C9a','C3a','C4a']);
});

test('sposta', () => {
  assert.deepEqual(sposta(['C3a','C4a','C5a'],'C3a',2), ['C4a','C5a','C3a']);
  assert.deepEqual(m, ['P3a','C2a','J1','C1a','C13a','Q3a']);
});
