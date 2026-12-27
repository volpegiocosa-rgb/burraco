import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mazzo, componi } from '../src/regole.js';
import { ErroreMossa, nuovoTavolo, siedi, riprendi, avvia, applica, punteggi } from '../src/partita.js';

// mulberry32: casualità ripetibile
function generatore(a) {
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tavolo(quanti = 4, traguardo = 2005) {
  let st = nuovoTavolo(traguardo, 'Anna', 't0');
  for (const [i, nome] of ['Bruno', 'Carla', 'Dario'].entries())
    if (i + 1 < quanti) st = siedi(st, i + 1, nome, `t${i + 1}`);
  return st;
}

const base = (modifiche = {}) => ({ ...avvia(tavolo(), 't0', generatore(1)), ...modifiche });
const PESCA = { tipo: 'pesca' };
const cala = (carte, gioco) => ({ tipo: 'cala', carte, gioco });
const scarta = carta => ({ tipo: 'scarta', carta });
const errore = fn => assert.throws(fn, ErroreMossa);

const PULITO = componi(['C1a', 'C2a', 'C3a', 'C4a', 'C5a', 'C6a', 'C7a']);
const TERNA = ['Q4a', 'Q5a', 'Q6a'];

// turno del posto 1 (coppia 1), già pescato
const inGioco = (mano, modifiche = {}) => base({ passo: 'gioca', mani: [['F3a'], mano, ['F4a'], ['F5a']], ...modifiche });
const conBurraco = { pozzettoPreso: [false, true], giochi: [[], [PULITO]] };

test('distribuzione', () => {
  const st = base();
  assert.deepEqual(st.mani.map(m => m.length), [11, 11, 11, 11]);
  assert.deepEqual(st.pozzetti.map(p => p.length), [11, 11]);
  assert.equal(st.scarti.length, 1);
  assert.equal(st.tallone.length, 41);
  assert.equal(st.mazziere, 0);
  assert.equal(st.turno, 1);
});

test('fuori turno, o cala prima di pescare', () => {
  errore(() => applica(base(), 2, PESCA));
  errore(() => applica(base({ mani: [[], [...TERNA, 'P9a'], [], []] }), 1, cala(TERNA)));
});

test('raccogli con 1 scarto', () => {
  const st = applica(base({ scarti: ['P9b'], mani: [[], ['P3a', 'P4a'], [], []] }), 1, { tipo: 'raccogli' });
  assert.equal(st.vietata, 'P9b');
  errore(() => applica(st, 1, scarta('P9b')));
  assert.equal(applica(st, 1, scarta('P3a')).turno, 2);
});

test('raccogli con 3 scarti', () => {
  const st = applica(base({ scarti: ['P9b', 'P10b', 'P11b'] }), 1, { tipo: 'raccogli' });
  assert.equal(st.mani[1].length, 14);
  assert.ok(['P9b', 'P10b', 'P11b'].every(c => st.mani[1].includes(c)));
  assert.deepEqual(st.scarti, []);
  assert.equal(st.vietata, null);
});

test('cala tutta la mano, pozzetto libero', () => {
  const st = applica(inGioco(TERNA), 1, cala(TERNA));
  assert.equal(st.mani[1].length, 11);
  assert.equal(st.turno, 1);
  assert.equal(st.passo, 'gioca');
  assert.equal(st.pozzettoPreso[1], true);
});

test('scarta l\'ultima, pozzetto libero', () => {
  const st = applica(inGioco(['P9a']), 1, scarta('P9a'));
  assert.equal(st.mani[1].length, 11);
  assert.equal(st.turno, 2);
  assert.equal(st.pozzettoPreso[1], true);
});

test('cala tutta la mano, pozzetto preso', () => {
  errore(() => applica(inGioco(TERNA, conBurraco), 1, cala(TERNA)));
});

test('cala lasciando 1 carta senza burraco, pozzetto preso', () => {
  errore(() => applica(inGioco([...TERNA, 'P9a'], { pozzettoPreso: [false, true] }), 1, cala(TERNA)));
});

test('cala lasciando solo J1, con burraco e pozzetto preso', () => {
  errore(() => applica(inGioco([...TERNA, 'J1'], conBurraco), 1, cala(TERNA)));
});

test('cala lasciando solo la vietata', () => {
  errore(() => applica(inGioco([...TERNA, 'P9a'], { vietata: 'P9a' }), 1, cala(TERNA)));
});

test('scarta l\'ultima P9a con burraco e pozzetto preso', () => {
  const st = applica(inGioco(['P9a'], conBurraco), 1, scarta('P9a'));
  assert.equal(st.fase, 'fineSmazzata');
  assert.equal(st.chiusoDa, 1);
  assert.equal(st.storico[0][1].chiusura, 100);
});

test('scarta l\'ultima senza burraco, o una matta, a pozzetto preso', () => {
  errore(() => applica(inGioco(['P9a'], { pozzettoPreso: [false, true] }), 1, scarta('P9a')));
  errore(() => applica(inGioco(['J1'], conBurraco), 1, scarta('J1')));
});

test('chiusura valida con tallone a 2: il bonus resta', () => {
  const st = applica(inGioco(['P9a'], { ...conBurraco, tallone: ['F9a', 'F10a'] }), 1, scarta('P9a'));
  assert.equal(st.chiusoDa, 1);
  assert.equal(st.storico[0][1].chiusura, 100);
});

test('pozzetto preso scartando con tallone a 2: niente -100, le carte contano contro', () => {
  const pozzetti = [['F6a'], ['J2', 'J3']];
  const st = applica(inGioco(['P9a'], { tallone: ['F9a', 'F10a'], pozzetti }), 1, scarta('P9a'));
  assert.equal(st.fase, 'fineSmazzata');
  assert.equal(st.chiusoDa, null);
  assert.equal(st.storico[0][1].pozzetto, 0);
  assert.equal(st.storico[0][1].mano, -(60 + 5)); // due jolly e il F5a del compagno
});

test('cala su gioco: 0', () => {
  const st = applica(inGioco(['C8a', 'P9a', 'P10a'], conBurraco), 1, cala(['C8a'], 0));
  assert.equal(st.giochi[1].length, 1);
  assert.equal(st.giochi[1][0].carte.length, 8);
  errore(() => applica(st, 1, cala(['C8a'], 0)));
});

test('cala su un gioco che non esiste', () => {
  errore(() => applica(inGioco(['C8a', 'P9a', 'P10a']), 1, cala(['C8a'], 0)));
});

test('carte ripetute in cala', () => {
  errore(() => applica(inGioco(['Q7a', 'F7a', 'P9a', 'P10a']), 1, cala(['Q7a', 'Q7a', 'F7a'])));
});

test('annulla dopo due cala', () => {
  const altra = ['F8a', 'F9a', 'F10a'];
  const prima = applica(base({ mani: [[], [...TERNA, ...altra, 'P9a', 'P10a'], [], []] }), 1, PESCA);
  let st = applica(prima, 1, cala(TERNA));
  st = applica(st, 1, cala(altra));
  st = applica(st, 1, { tipo: 'annulla' });
  assert.deepEqual(st.mani, prima.mani);
  assert.deepEqual(st.giochi, prima.giochi);
});

test('annulla dopo il pozzetto', () => {
  const st = applica(applica(base({ mani: [[], TERNA.slice(0, 2), [], []], tallone: ['F9a', 'F10a', 'F11a', 'Q6a'] }), 1, PESCA), 1, cala(TERNA));
  assert.equal(st.pozzettoPreso[1], true);
  errore(() => applica(st, 1, { tipo: 'annulla' }));
});

test('tallone a 3, pesca, scarta', () => {
  let st = applica(base({ tallone: ['F9a', 'F10a', 'F11a'] }), 1, PESCA);
  st = applica(st, 1, scarta(st.mani[1][0]));
  assert.equal(st.fase, 'fineSmazzata');
  assert.equal(st.chiusoDa, null);
});

test('la pescata dal tallone non compare nel testo', () => {
  const st = applica(base(), 1, PESCA);
  assert.equal(st.ultima.posto, 1);
  assert.equal(st.ultima.testo, 'Bruno pesca dal tallone');
});

// ultimo scarto della smazzata: 0 punti netti per le coppie, contano solo quelli già in punti
function ultimaMano(punti) {
  const st = base({ passo: 'gioca', punti, tallone: [], mani: [[], ['F3a', 'F4a'], [], []], pozzettoPreso: [true, true] });
  return applica(st, 1, scarta('F3a'));
}

test('parità 2010-2010 con traguardo 2005', () => {
  const st = ultimaMano([2010, 2015]); // il F4a in mano toglie 5 alla coppia 1
  assert.deepEqual(st.punti, [2010, 2010]);
  assert.equal(st.fase, 'fineSmazzata');
});

test('2010-1900 con traguardo 2005', () => {
  const st = ultimaMano([2010, 1905]);
  assert.deepEqual(st.punti, [2010, 1900]);
  assert.equal(st.fase, 'finePartita');
  errore(() => applica(st, 0, { tipo: 'prossima' }));
});

test('prossima: ruota il mazziere, ridistribuisce e tiene i punti', () => {
  const fine = ultimaMano([0, 0]);
  const st = applica(fine, 3, { tipo: 'prossima' }, generatore(2));
  assert.equal(st.fase, 'gioco');
  assert.equal(st.mazziere, 1);
  assert.equal(st.turno, 2);
  assert.equal(st.tallone.length, 41);
  assert.deepEqual(st.punti, fine.punti);
  assert.deepEqual(st.storico, fine.storico);
});

test('siedi su posto occupato', () => {
  assert.throws(() => siedi(tavolo(2), 1, 'Elsa', 't9'), { name: 'ErroreMossa', message: 'Posto già occupato' });
});

test('siedi: chi è già seduto si sposta, l\'host porta con sé il ruolo', () => {
  const st = siedi(tavolo(2), 2, 'Anna', 't0');
  assert.equal(st.giocatori[0], null);
  assert.deepEqual(st.giocatori[2], { nome: 'Anna', token: 't0' });
  assert.equal(st.host, 2);
});

test('siedi: nome da 1 a 16 caratteri e unico', () => {
  for (const nome of ['', '   ', 'x'.repeat(17), ' anna '])
    errore(() => siedi(tavolo(2), 2, nome, 't9'));
  assert.equal(siedi(tavolo(2), 2, `  ${'x'.repeat(16)}  `, 't9').giocatori[2].nome, 'x'.repeat(16));
});

test('avvia con 3 seduti, o da non host', () => {
  errore(() => avvia(tavolo(3), 't0'));
  errore(() => avvia(tavolo(), 't1'));
});

test('riprendi del posto dell\'host', () => {
  const st = riprendi(tavolo(), 0, 'nuovo');
  errore(() => avvia(st, 't0'));
  assert.equal(avvia(st, 'nuovo').fase, 'gioco');
});

test('riprendi di un posto vuoto o inesistente', () => {
  for (const posto of [3, 4, -1, 1.5, '0', undefined, 'length'])
    assert.throws(() => riprendi(tavolo(3), posto, 'nuovo'), { name: 'ErroreMossa', message: 'Posto vuoto' });
});

test('riprendi un secondo posto con lo stesso token', () => {
  assert.throws(() => riprendi(tavolo(), 2, 't1'), { name: 'ErroreMossa', message: 'Sei già seduto a questo tavolo' });
  assert.equal(riprendi(tavolo(), 1, 't1').giocatori[1].token, 't1');
});

test('pesca in attesa', () => {
  errore(() => applica(tavolo(), 1, PESCA));
});

test('prossima durante il gioco', () => {
  errore(() => applica(base(), 0, { tipo: 'prossima' }));
});

test('seconda pesca nello stesso turno', () => {
  errore(() => applica(applica(base(), 1, PESCA), 1, PESCA));
});

test('traguardo 999', () => {
  errore(() => nuovoTavolo(999, 'Anna', 't0'));
});

test('purezza', () => {
  const puro = (fn, st, ...args) => {
    const copia = structuredClone(st);
    const nuovo = fn(st, ...args);
    assert.deepEqual(st, copia);
    return nuovo;
  };
  let st = puro(siedi, tavolo(3), 3, 'Dario', 't3');
  st = puro(riprendi, st, 3, 't3bis');
  st = puro(avvia, st, 't0', generatore(3));
  st = puro(applica, st, 1, PESCA);
  st = puro(applica, st, 1, { tipo: 'annulla' });
  puro(applica, st, 1, scarta(st.mani[1][0]));
  puro(applica, base(), 1, { tipo: 'raccogli' });
  puro(applica, ultimaMano([0, 0]), 3, { tipo: 'prossima' }, generatore(4));
  puro(applica, inGioco(['C8a', 'P9a', 'P10a'], conBurraco), 1, cala(['C8a'], 0));
  puro(applica, inGioco(['P9a'], conBurraco), 1, scarta('P9a'));
});

test('punteggio, con chiusura del posto 0', () => {
  const st = base({ chiusoDa: 0, pozzettoPreso: [true, false], giochi: [[PULITO], []], mani: [[], ['P13a'], ['J1'], ['P3a']] });
  assert.deepEqual(punteggi(st), [
    { burrachi: 200, carte: 60, chiusura: 100, pozzetto: 0, mano: -30, totale: 330 },
    { burrachi: 0, carte: 0, chiusura: 0, pozzetto: -100, mano: -15, totale: -115 }]);
});

const UNICHE = mazzo().sort();
function controlla(st) {
  const carte = [...st.mani, st.tallone, st.scarti, ...st.pozzetti, ...st.giochi.flat().map(g => g.carte)].flat();
  // il pozzetto preso viene svuotato: nessuna carta è contata due volte
  assert.deepEqual(carte.sort(), UNICHE);
}

test('simulazione: 200 smazzate a seme fisso', () => {
  const random = generatore(12345);
  const scegli = n => Math.floor(random() * n);
  const prova = (st, mossa) => {
    try {
      const nuovo = applica(st, st.turno, mossa, random);
      controlla(nuovo);
      return nuovo;
    } catch (e) {
      if (e instanceof ErroreMossa) return null;
      throw e;
    }
  };
  let st = avvia(tavolo(), 't0', random);
  let chiusure = 0, pozzetti = 0;
  for (let smazzata = 0; smazzata < 200; smazzata++) {
    controlla(st);
    for (let turni = 0; st.fase === 'gioco'; turni++) {
      assert.ok(turni < 1000, 'la smazzata non finisce');
      const posto = st.turno;
      const primo = prova(st, random() < 0.3 ? { tipo: 'raccogli' } : PESCA);
      assert.ok(primo, 'nessuna pescata valida');
      st = primo;
      for (let i = 0; i < 40; i++) {
        const mano = st.mani[posto];
        if (mano.length < 3) break;
        const terna = [...new Set([0, 1, 2].map(() => mano[scegli(mano.length)]))];
        if (componi(terna)) st = prova(st, cala(terna)) ?? st;
      }
      for (const carta of [...st.mani[posto]])
        for (const [i, g] of st.giochi[posto % 2].entries())
          if (st.mani[posto].includes(carta) && componi([...g.carte, carta])) st = prova(st, cala([carta], i)) ?? st;
      if (random() < 0.1) st = prova(st, { tipo: 'annulla' }) ?? st;
      const mano = [...st.mani[posto]];
      let dopo = null;
      while (!dopo && mano.length) dopo = prova(st, scarta(mano.splice(scegli(mano.length), 1)[0]));
      assert.ok(dopo, 'nessuno scarto valido');
      st = dopo;
    }
    if (st.chiusoDa !== null) chiusure++;
    pozzetti += st.pozzettoPreso.filter(Boolean).length;
    st = st.fase === 'finePartita' ? avvia(tavolo(), 't0', random) : applica(st, 0, { tipo: 'prossima' }, random);
  }
  assert.ok(chiusure > 0 && pozzetti > 0, `chiusure ${chiusure}, pozzetti ${pozzetti}`);
});

function duello() {
  const st = siedi(nuovoTavolo(505, 'Anna', 't0', 2), 1, 'Bruno', 't1');
  return avvia(st, 't0', generatore(1));
}

test('due giocatori: posti e distribuzione', () => {
  errore(() => nuovoTavolo(505, 'Anna', 't0', 3));
  const solo = nuovoTavolo(505, 'Anna', 't0', 2);
  errore(() => siedi(solo, 2, 'Bruno', 't1'));
  errore(() => avvia(solo, 't0'));
  const st = duello();
  assert.deepEqual(st.mani.map(m => m.length), [11, 11]);
  assert.deepEqual(st.pozzetti.map(p => p.length), [11, 11]);
  assert.equal(st.tallone.length, 63);
  assert.equal(st.turno, 1);
});

test('due giocatori: turni alternati, punti e mazziere', () => {
  let st = duello();
  for (const posto of [1, 0]) {
    st = applica(st, posto, PESCA);
    st = applica(st, posto, scarta(st.mani[posto][0]));
    assert.equal(st.turno, 1 - posto);
  }
  st = { ...st, passo: 'gioca', tallone: ['Q9a', 'Q9b'], mani: [['F3a'], ['P13a', 'P9a']] };
  assert.deepEqual(punteggi(st).map(v => v.mano), [-5, -20]);
  st = applica(st, 1, scarta('P9a'));
  assert.equal(st.fase, 'fineSmazzata');
  st = applica(st, 0, { tipo: 'prossima' }, generatore(2));
  assert.equal(st.mazziere, 1);
  assert.equal(st.turno, 0);
});
