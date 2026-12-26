import { seme, valore, eMatta } from './regole.js';

const SEMI = 'CQFP';

function chiave(carta, ordine) {
  const s = SEMI.indexOf(seme(carta));
  // 2 e jolly in fondo, i jolly per ultimi
  if (eMatta(carta)) return 1000 + (seme(carta) ? s : SEMI.length);
  const v = valore(carta) === 1 ? 14 : valore(carta);
  return ordine === 'valore' ? v * 10 + s : s * 100 + v;
}

export function ordina(mano, ordine, salvata = []) {
  if (ordine === 'mano') {
    return [...salvata.filter(c => mano.includes(c)), ...mano.filter(c => !salvata.includes(c))];
  }
  return [...mano].sort((a, b) => chiave(a, ordine) - chiave(b, ordine) || a.localeCompare(b));
}

export function sposta(mano, carta, indice) {
  const resto = mano.filter(c => c !== carta);
  resto.splice(indice, 0, carta);
  return resto;
}
