import { mazzo, mescola, eMatta, puntiCarta, componi, puntiBurraco } from './regole.js';

export class ErroreMossa extends Error {
  name = 'ErroreMossa';
}

const TRAGUARDI = [505, 1005, 1505, 2005];

function esigi(condizione, messaggio) {
  if (!condizione) throw new ErroreMossa(messaggio);
}

export const coppia = posto => posto % 2;

function nomeValido(nome) {
  const pulito = String(nome ?? '').trim();
  esigi(pulito.length >= 1 && pulito.length <= 16, 'Il nome deve avere da 1 a 16 caratteri');
  return pulito;
}

const esistePosto = (stato, posto) => [...stato.giocatori.keys()].includes(posto);

// quanti: 2 (uno contro uno) o 4 (a coppie); la squadra è sempre posto % 2
export function nuovoTavolo(traguardo, nome, token, quanti = 4) {
  esigi(TRAGUARDI.includes(traguardo), 'Traguardo non valido');
  esigi([2, 4].includes(quanti), 'Si gioca in 2 o in 4');
  return {
    fase: 'attesa', traguardo, host: 0,
    giocatori: [{ nome: nomeValido(nome), token }, ...Array(quanti - 1).fill(null)],
    mazziere: 0, turno: 1, passo: 'pesca',
    mani: Array.from({ length: quanti }, () => []), tallone: [], scarti: [], pozzetti: [[], []],
    pozzettoPreso: [false, false], giochi: [[], []], vietata: null,
    annulla: null, chiusoDa: null, punti: [0, 0], storico: [], ultima: null,
  };
}

export function siedi(stato, posto, nome, token) {
  esigi(stato.fase === 'attesa', 'La partita è già iniziata');
  esigi(esistePosto(stato, posto), 'Posto non valido');
  const s = structuredClone(stato);
  const prima = s.giocatori.findIndex(g => g?.token === token);
  esigi(!s.giocatori[posto] || posto === prima, 'Posto già occupato');
  const pulito = nomeValido(nome);
  esigi(!s.giocatori.some((g, i) => i !== prima && g?.nome.toLowerCase() === pulito.toLowerCase()), 'Nome già usato');
  if (prima >= 0) {
    s.giocatori[prima] = null;
    if (s.host === prima) s.host = posto;
  }
  s.giocatori[posto] = { nome: pulito, token };
  return s;
}

export function riprendi(stato, posto, token) {
  esigi(esistePosto(stato, posto) && stato.giocatori[posto], 'Posto vuoto');
  esigi(!stato.giocatori.some((g, i) => i !== posto && g?.token === token), 'Sei già seduto a questo tavolo');
  const s = structuredClone(stato);
  s.giocatori[posto].token = token;
  return s;
}

export function avvia(stato, token, random = Math.random) {
  esigi(stato.fase === 'attesa', 'La partita è già iniziata');
  esigi(stato.giocatori[stato.host].token === token, 'Solo chi ha creato il tavolo può avviare');
  esigi(stato.giocatori.every(Boolean), `Servono ${stato.giocatori.length} giocatori`);
  return distribuisci(structuredClone(stato), random);
}

function distribuisci(s, random) {
  const carte = mescola(mazzo(), random);
  const prendi = n => carte.splice(0, n);
  return Object.assign(s, {
    fase: 'gioco', turno: (s.mazziere + 1) % s.giocatori.length, passo: 'pesca',
    mani: s.giocatori.map(() => prendi(11)),
    pozzetti: [prendi(11), prendi(11)],
    scarti: prendi(1), tallone: carte,
    pozzettoPreso: [false, false], giochi: [[], []],
    vietata: null, annulla: null, chiusoDa: null, ultima: null,
  });
}

export function punteggi(stato) {
  return [0, 1].map(c => {
    const somma = carte => carte.reduce((tot, carta) => tot + puntiCarta(carta), 0);
    const voce = {
      burrachi: stato.giochi[c].reduce((tot, g) => tot + puntiBurraco(g), 0),
      carte: somma(stato.giochi[c].flatMap(g => g.carte)),
      chiusura: stato.chiusoDa !== null && coppia(stato.chiusoDa) === c ? 100 : 0,
      pozzetto: stato.pozzettoPreso[c] ? 0 : -100,
      mano: 0 - somma(stato.mani.filter((_, posto) => coppia(posto) === c).flat()),
    };
    voce.totale = voce.burrachi + voce.carte + voce.chiusura + voce.pozzetto + voce.mano;
    return voce;
  });
}

const haBurraco = (s, c) => s.giochi[c].some(g => puntiBurraco(g) > 0);

function prendiPozzetto(s, posto) {
  const c = coppia(posto);
  s.mani[posto] = s.pozzetti[c];
  s.pozzetti[c] = [];
  s.pozzettoPreso[c] = true;
  s.annulla = null;
}

function fineSmazzata(s) {
  const voci = punteggi(s);
  s.storico.push(voci);
  s.punti = s.punti.map((p, c) => p + voci[c].totale);
  const [a, b] = s.punti;
  s.fase = Math.max(a, b) >= s.traguardo && a !== b ? 'finePartita' : 'fineSmazzata';
}

export function applica(stato, posto, mossa, random = Math.random) {
  const s = structuredClone(stato);
  const tipo = mossa?.tipo;
  const nome = s.giocatori[posto]?.nome;

  if (tipo === 'prossima') {
    esigi(s.fase === 'fineSmazzata', 'La smazzata non è finita');
    esigi(nome, 'Non sei seduto al tavolo');
    s.mazziere = (s.mazziere + 1) % s.giocatori.length;
    return distribuisci(s, random);
  }

  esigi(s.fase === 'gioco', 'Non si sta giocando');
  esigi(posto === s.turno, 'Non è il tuo turno');
  const c = coppia(posto);
  const mano = s.mani[posto];
  const annota = testo => { s.ultima = { posto, testo: `${nome} ${testo}` }; };

  if (tipo === 'pesca' || tipo === 'raccogli') {
    esigi(s.passo === 'pesca', 'Hai già pescato');
    if (tipo === 'pesca') {
      mano.push(s.tallone.pop());
      annota('pesca dal tallone');
    } else {
      esigi(s.scarti.length, 'Non ci sono scarti');
      if (s.scarti.length === 1) s.vietata = s.scarti[0];
      mano.push(...s.scarti.splice(0));
      annota('raccoglie gli scarti');
    }
    s.passo = 'gioca';
    s.annulla = structuredClone({ mano, giochi: s.giochi });
    return s;
  }

  esigi(s.passo === 'gioca', 'Prima devi pescare o raccogliere');

  if (tipo === 'cala') {
    const { carte, gioco } = mossa;
    esigi(Array.isArray(carte) && carte.length, 'Scegli le carte da calare');
    esigi(new Set(carte).size === carte.length && carte.every(x => mano.includes(x)), 'Carte non valide');
    const nuovo = gioco == null;
    esigi(nuovo || (Number.isInteger(gioco) && s.giochi[c][gioco]), 'Gioco inesistente');
    const composto = componi(nuovo ? carte : [...s.giochi[c][gioco].carte, ...carte]);
    esigi(composto, 'Combinazione non valida');
    if (nuovo) s.giochi[c].push(composto);
    else s.giochi[c][gioco] = composto;
    const resto = mano.filter(x => !carte.includes(x));
    s.mani[posto] = resto;
    annota(nuovo ? 'cala un gioco' : 'attacca a un gioco');
    if (resto.length === 0) {
      esigi(!s.pozzettoPreso[c], 'Devi tenere una carta da scartare');
      prendiPozzetto(s, posto);
    } else if (resto.length === 1) {
      esigi(resto[0] !== s.vietata, 'Ti resterebbe solo la carta appena raccolta, che non puoi scartare');
      if (s.pozzettoPreso[c]) {
        esigi(haBurraco(s, c), 'Per chiudere serve un burraco');
        esigi(!eMatta(resto[0]), 'Non puoi chiudere scartando una matta');
      }
    }
    return s;
  }

  if (tipo === 'annulla') {
    esigi(s.annulla, 'Non c\'è niente da annullare');
    s.mani[posto] = [...s.annulla.mano];
    s.giochi = structuredClone(s.annulla.giochi);
    annota('annulla le calate');
    return s;
  }

  if (tipo === 'scarta') {
    const { carta } = mossa;
    esigi(mano.includes(carta), 'Non hai questa carta');
    esigi(carta !== s.vietata, 'Non puoi scartare la carta appena raccolta');
    s.mani[posto] = mano.filter(x => x !== carta);
    s.scarti.push(carta);
    annota('scarta');
    if (s.mani[posto].length === 0) {
      if (!s.pozzettoPreso[c]) {
        prendiPozzetto(s, posto);
      } else {
        esigi(haBurraco(s, c), 'Per chiudere serve un burraco');
        esigi(!eMatta(carta), 'Non puoi chiudere scartando una matta');
        s.chiusoDa = posto;
      }
    }
    s.vietata = null;
    s.annulla = null;
    if (s.chiusoDa !== null || s.tallone.length <= 2) {
      fineSmazzata(s);
    } else {
      s.turno = (posto + 1) % s.giocatori.length;
      s.passo = 'pesca';
    }
    return s;
  }

  throw new ErroreMossa('Mossa sconosciuta');
}
