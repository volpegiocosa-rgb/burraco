import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mazzo, mescola, seme, valore, eMatta, puntiCarta, componi, puntiBurraco } from '../src/regole.js';

const s = (...c) => componi(c);

test('burraco pulito: il 2 naturale non è una matta', () => {
  const pulito = s('C1a','C2a','C3a','C4a','C5a','C6a','C7a');
  assert.equal(pulito.matta, null);
  assert.equal(puntiBurraco(pulito), 200);
});

test('burraco sporco: il jolly occupa il buco', () => {
  const sporco = s('C1a','J1','C3a','C4a','C5a','C6a','C7a');
  assert.equal(sporco.matta, 'J1');
  assert.equal(sporco.carte[1], 'J1');
  assert.equal(puntiBurraco(sporco), 100);
});

test('gioco sotto le sette carte: nessun punto burraco', () => {
  assert.equal(puntiBurraco(s('C4a','C5a','C6a')), 0);
});

test('scala: al massimo una matta', () => {
  assert.equal(s('C5a','C2a','J1'), null);
  assert.equal(s('C2a','C3a','C4a','J1').matta, 'J1');
  assert.equal(s('C4a','C5a','C6a','C2a').matta, 'C2a');
  assert.equal(s('C2a','C2b','C3a','C4a').tipo, 'scala'); // un 2 naturale e uno matta
});

test('scala: asso alto e basso, niente giro', () => {
  assert.equal(s('C12a','C13a','C1a').matta, null);
  assert.equal(s('C13a','C1a','C2a').matta, 'C2a'); // 2 al posto della donna
  assert.equal(s('C13a','C1a','C2a','C3a'), null);
});

test('scala: combinazioni non valide', () => {
  assert.equal(s('C4a','C4b','C5a'), null);
  assert.equal(s('C4a','Q5a','C6a'), null);
  assert.equal(s('C4a','C5a'), null);
});

test('gruppo: stesso valore, al massimo una matta, niente gruppo di 2', () => {
  assert.equal(s('C7a','Q7a','C7b').tipo, 'gruppo');
  assert.equal(s('C7a','Q7a','P2a').matta, 'P2a');
  assert.equal(s('C7a','J1','P2a'), null);
  assert.equal(s('C2a','Q2a','F2a'), null);
  assert.equal(s('C2a','Q2a','J1'), null);
});

test('la carta vera libera la matta, che va in fondo o in basso se in alto c\'è l\'asso', () => {
  assert.deepEqual(s('C4a','J1','C6a','C5a').carte, ['C4a','C5a','C6a','J1']);
  assert.deepEqual(s('C12a','C13a','C1a','J1').carte, ['J1','C12a','C13a','C1a']);
});

test('punti delle carte', () => {
  assert.deepEqual(['J1','P2a','P1a','P13a','P8a','P7a','P3a'].map(puntiCarta), [30,20,15,10,10,5,5]);
});

test('seme, valore e matta', () => {
  assert.deepEqual(['C12a','J1'].map(seme), ['C', null]);
  assert.deepEqual(['C12a','J1'].map(valore), [12, 0]);
  assert.deepEqual(['J1','P2a','P3a'].map(eMatta), [true, true, false]);
});

test('mazzo di 108 carte uniche', () => {
  assert.equal(new Set(mazzo()).size, 108);
  assert.equal(mazzo().length, 108);
});

test('mescola e componi non modificano gli argomenti', () => {
  const carte = Object.freeze(['C6a','C4a','C5a']);
  assert.deepEqual(mescola(carte, () => 0), ['C4a','C5a','C6a']);
  assert.deepEqual(componi(carte).carte, ['C4a','C5a','C6a']);
});

test('scala completa con i due assi: 14 carte, pulita, e nessun posto per il jolly', () => {
  const carte = ['C1a', ...Array.from({ length: 12 }, (_, i) => `C${i + 2}a`), 'C1b'];
  assert.equal(carte.length, 14);
  assert.equal(componi(carte).matta, null);
  assert.equal(puntiBurraco(componi(carte)), 200);
  assert.equal(componi([...carte, 'J1']), null);
});
