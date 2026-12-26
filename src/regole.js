export function mazzo() {
  const carte = ['J1', 'J2', 'J3', 'J4'];
  for (const m of 'ab')
    for (const s of 'CQFP')
      for (let v = 1; v <= 13; v++) carte.push(s + v + m);
  return carte;
}

export function mescola(carte, random = Math.random) {
  const copia = [...carte];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

export const seme = c => c[0] === 'J' ? null : c[0];
export const valore = c => c[0] === 'J' ? 0 : parseInt(c.slice(1), 10);
export const eMatta = c => c[0] === 'J' || valore(c) === 2;

export function puntiCarta(c) {
  if (c[0] === 'J') return 30;
  const v = valore(c);
  if (v === 2) return 20;
  if (v === 1) return 15;
  return v >= 8 ? 10 : 5;
}

export function componi(carte) {
  if (carte.length < 3) return null;
  // prima senza matta: un 2 al suo posto vale come 2 naturale
  for (const matta of [null, ...carte.filter(eMatta)]) {
    const ordinate = scala(carte.filter(c => c !== matta), matta);
    if (ordinate) return { tipo: 'scala', carte: ordinate, matta };
  }
  return gruppo(carte);
}

function scala(naturali, matta) {
  if (naturali.some(c => c[0] === 'J' || seme(c) !== seme(naturali[0]))) return null;
  const assi = naturali.filter(c => valore(c) === 1);
  const altre = naturali.filter(c => valore(c) !== 1).map(c => [valore(c), c]);
  const posAssi = [[[]], [[1], [14]], [[1, 14]]][assi.length] ?? [];
  for (const pos of posAssi) {
    const posti = new Map([...altre, ...pos.map((p, i) => [p, assi[i]])]);
    if (posti.size !== naturali.length) continue; // posizioni doppie
    const min = Math.min(...posti.keys());
    const max = Math.max(...posti.keys());
    const buchi = max - min + 1 - posti.size;
    if (buchi > (matta ? 1 : 0)) continue;
    const ordinate = [];
    for (let p = min; p <= max; p++) ordinate.push(posti.get(p) ?? matta);
    if (matta && !buchi) {
      if (max < 14) ordinate.push(matta);
      else if (min > 1) ordinate.unshift(matta);
      else continue;
    }
    return ordinate;
  }
  return null;
}

function gruppo(carte) {
  const matte = carte.filter(eMatta);
  const naturali = carte.filter(c => !eMatta(c));
  if (matte.length > 1 || naturali.some(c => valore(c) !== valore(naturali[0]))) return null;
  return { tipo: 'gruppo', carte: [...naturali, ...matte], matta: matte[0] ?? null };
}

export function puntiBurraco(gioco) {
  if (gioco.carte.length < 7) return 0;
  return gioco.matta ? 100 : 200;
}
