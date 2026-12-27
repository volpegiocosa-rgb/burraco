import { URL_SUPABASE, CHIAVE } from './config.js';
import { nuovoTavolo, siedi, riprendi, avvia, applica, coppia } from './partita.js';
import { creaTavolo, apriTavolo, ErroreRete } from './rete.js';
import { ordina, sposta } from './ordine.js';
import { disegna } from './vista.js';
import { disegnaChat } from './chat.js';

const radice = document.getElementById('radice');
const parametri = new URLSearchParams(location.search);
let id = parametri.get('t');
// modo di prova: ogni scheda con g=2..4 ha la propria identità
const g = ['2', '3', '4'].includes(parametri.get('g')) ? parametri.get('g') : null;
const prefisso = g ? `g${g}.` : '';
// memoria del browser bloccata o piena: la copia in pagina basta finché non si ricarica
const memoria = new Map();
function leggi(k) {
  if (memoria.has(k)) return memoria.get(k);
  try {
    return localStorage.getItem(`${prefisso}burraco.${k}`);
  } catch {
    return null;
  }
}
function scrivi(k, v) {
  memoria.set(k, v);
  try {
    localStorage.setItem(`${prefisso}burraco.${k}`, v);
  } catch (errore) {
    console.warn(errore);
  }
}

const token = leggi('token') || crypto.randomUUID();
scrivi('token', token);

const modello = {
  stato: null, posto: null, selezione: new Set(), ordine: leggi('ordine') || 'seme',
  mano: [], nuove: new Set(), occupato: false, messaggio: '', dettaglio: false,
  // oltre al contratto base: moduli e schermate fuori dal tavolo
  schermata: 'carica', nome: leggi('nome') || '', traguardo: 2005, giocatori: 4, conferma: null, link: '',
};
let client, tavolo, precedente;
const chat = { messaggi: undefined, posto: null, aperta: false, nonLetti: 0, invio: false, avviso: '' };

function aggiornaChat() {
  chat.posto = modello.schermata === 'tavolo' ? modello.posto : null;
  if (chat.posto === null) chat.aperta = false;
  const letto = Number(leggi(`chat.${id}`)) || 0;
  const ultimo = chat.messaggi?.at(-1)?.id ?? 0;
  const letta = chat.aperta && document.visibilityState !== 'hidden';
  if (letta && ultimo > letto) scrivi(`chat.${id}`, ultimo);
  chat.nonLetti = letta ? 0 : chat.messaggi?.filter(m => m.id > letto && m.posto !== chat.posto).length ?? 0;
  chat.turno = modello.stato?.fase === 'gioco' && modello.stato.turno === chat.posto;
  const { fallito } = chat;
  // la risposta si era persa ma il messaggio era arrivato
  if (fallito && chat.messaggi?.some(m => m.id > fallito.dopo && m.posto === fallito.posto && m.testo === fallito.testo)) {
    Object.assign(chat, { fallito: null, avviso: '' });
  }
  // prima del disegno del tavolo: su PC il pannello gli toglie spazio e le carte si rimisurano
  radice.classList.toggle('con-chat', chat.aperta);
}

const mostraChat = () => {
  aggiornaChat();
  disegnaChat(radice, chat, azioni);
};

function mostra() {
  aggiornaChat();
  disegna(radice, modello, azioni);
  disegnaChat(radice, chat, azioni);
}
const indirizzo = q => {
  const p = new URLSearchParams(q);
  if (g) p.set('g', g);
  return `${location.pathname}${p.toString() ? `?${p}` : ''}`;
};

// l'ordine manuale vale solo per la smazzata in cui è nato: le stesse sigle tornano a ogni mazzo
const salva = (carte, cosa = 'mano') => scrivi(`${cosa}.${id}`, JSON.stringify({ smazzata: modello.stato.storico.length, carte }));

function salvata(cosa = 'mano') {
  try {
    const { smazzata, carte } = JSON.parse(leggi(`${cosa}.${id}`));
    return smazzata === modello.stato.storico.length ? carte : null;
  } catch {
    return null;
  }
}

function riordina() {
  const mano = modello.stato?.mani[modello.posto] ?? [];
  let carte = null;
  if (modello.ordine === 'mano' && mano.length) {
    carte = salvata();
    if (!carte) cambiaOrdine('seme');
  }
  modello.mano = ordina(mano, modello.ordine, carte ?? []);
  if (carte) salva(modello.mano);
}

function segnaNuove(prima, stato, posto) {
  if (stato.fase !== 'gioco' || prima?.fase !== 'gioco') return modello.nuove.clear();
  const c = coppia(posto);
  const scartato = prima.turno === posto && stato.turno !== posto;
  if (scartato) modello.nuove.clear();
  const pescato = prima.turno === posto && prima.passo === 'pesca' && stato.passo === 'gioca';
  const pozzetto = !prima.pozzettoPreso[c] && stato.pozzettoPreso[c];
  if (pescato || pozzetto) {
    for (const carta of stato.mani[posto]) if (!prima.mani[posto].includes(carta)) modello.nuove.add(carta);
  }
}

function adotta(stato) {
  const trovato = stato.giocatori.findIndex(x => x?.token === token);
  const posto = trovato < 0 ? null : trovato;
  Object.assign(modello, { stato, posto, schermata: 'tavolo' });
  if (posto !== null) {
    segnaNuove(precedente, stato, posto);
    // dopo una ricarica: le evidenziate sono quelle salvate
    if (!precedente) for (const carta of salvata('nuove') ?? []) modello.nuove.add(carta);
    salva([...modello.nuove], 'nuove');
  }
  precedente = stato;
  if (stato.fase !== 'gioco') modello.dettaglio = false;
  riordina();
  // un avviso vecchio non vale più; quello di una mossa in corso arriva dopo
  if (!modello.occupato) modello.messaggio = '';
  for (const carta of modello.selezione) if (!modello.mano.includes(carta)) modello.selezione.delete(carta);
  mostra();
}

function segnala(errore) {
  if (errore instanceof ErroreRete) console.error(errore.cause);
  else if (!['ErroreMossa', 'ErroreConflitto'].includes(errore.name)) console.error(errore);
  modello.messaggio = errore.message;
}

async function esegui(lavoro) {
  if (modello.occupato) return;
  Object.assign(modello, { occupato: true, messaggio: '' });
  mostra();
  try {
    await lavoro();
    modello.selezione.clear();
    modello.conferma = null;
  } catch (errore) {
    segnala(errore);
  }
  modello.occupato = false;
  mostra();
}

const invia = trasforma => esegui(() => tavolo.invia(trasforma));
const mossa = m => invia(s => applica(s, modello.posto, m));
const avvisa = messaggio => { modello.messaggio = messaggio; mostra(); };

function cambiaOrdine(ordine) {
  modello.ordine = ordine;
  scrivi('ordine', ordine);
}

const azioni = {
  nome: v => { modello.nome = v; },
  traguardo: v => { modello.traguardo = v; },
  giocatori: v => { modello.giocatori = v; },
  crea: () => esegui(async () => {
    const stato = nuovoTavolo(modello.traguardo, modello.nome, token, modello.giocatori);
    scrivi('nome', stato.giocatori[0].nome);
    id = await creaTavolo(client, stato);
    // senza ricaricare: con la memoria bloccata si perderebbe l'identità di chi crea
    history.replaceState(null, '', indirizzo({ t: id }));
    await parti();
  }),
  siedi: posto => {
    scrivi('nome', modello.nome.trim());
    invia(s => siedi(s, posto, modello.nome, token));
  },
  async copia() {
    const url = modello.link;
    try {
      if (navigator.share) await navigator.share({ title: 'Burraco', url });
      else {
        await navigator.clipboard.writeText(url);
        avvisa('Link copiato');
      }
    } catch (errore) {
      if (errore.name !== 'AbortError') avvisa('Copia il link scritto qui sotto');
    }
  },
  inizia: () => invia(s => avvia(s, token)),
  chiedi: posto => { modello.conferma = posto; mostra(); },
  sonoIo: () => invia(s => riprendi(s, modello.conferma, token)),
  tocca(carta) {
    if (modello.occupato) return;
    if (!modello.selezione.delete(carta)) modello.selezione.add(carta);
    modello.messaggio = '';
    mostra();
  },
  pesca: () => mossa({ tipo: 'pesca' }),
  scarti() {
    if (modello.stato.passo === 'pesca') return mossa({ tipo: 'raccogli' });
    if (modello.stato.turno === modello.posto && modello.selezione.size !== 1) return avvisa('Seleziona una sola carta da scartare');
    mossa({ tipo: 'scarta', carta: [...modello.selezione][0] });
  },
  cala: () => mossa({ tipo: 'cala', carte: [...modello.selezione] }),
  attacca: gioco => mossa({ tipo: 'cala', carte: [...modello.selezione], gioco }),
  annulla: () => mossa({ tipo: 'annulla' }),
  ordina() {
    if (modello.occupato) return;
    cambiaOrdine(modello.ordine === 'seme' ? 'valore' : 'seme');
    riordina();
    mostra();
  },
  sposta(carta, indice) {
    if (modello.occupato) return;
    salva(sposta(modello.mano, carta, indice));
    cambiaOrdine('mano');
    riordina();
    mostra();
  },
  prossima: () => mossa({ tipo: 'prossima' }),
  dettaglio() {
    modello.dettaglio = !modello.dettaglio;
    mostra();
  },
  nuovoTavolo: () => location.assign(indirizzo({})),
  chat(aperta) {
    chat.aperta = aperta;
    mostra();
  },
  // non passa da esegui: la chat non blocca le mosse e le mosse non bloccano la chat
  async scriviChat(testo) {
    if (chat.invio) return;
    Object.assign(chat, { invio: true, avviso: '', fallito: null });
    const prima = { testo, posto: modello.posto, dopo: chat.messaggi?.at(-1)?.id ?? 0 };
    mostraChat();
    let riuscito = true;
    try {
      await tavolo.scrivi(modello.posto, modello.stato.giocatori[modello.posto].nome, testo);
    } catch (errore) {
      riuscito = false;
      console.error(errore.cause ?? errore);
      chat.avviso = `Messaggio non inviato. ${errore.message}`;
      chat.fallito = prima;
    }
    chat.invio = false;
    mostraChat();
    return riuscito;
  },
};

async function parti() {
  if (!CHIAVE) {
    modello.schermata = 'errore';
    modello.messaggio = 'Il gioco non è ancora configurato: manca la chiave di Supabase in src/config.js.';
    return mostra();
  }
  client ??= window.supabase.createClient(URL_SUPABASE, CHIAVE);
  if (id === null) {
    modello.schermata = 'inizio';
    return mostra();
  }
  modello.link = new URL(`${location.pathname}?t=${encodeURIComponent(id)}`, location.origin).href;
  Object.assign(modello, { schermata: 'carica', messaggio: '' });
  mostra();
  try {
    tavolo = await apriTavolo(client, id, adotta, messaggi => {
      chat.messaggi = messaggi;
      mostraChat();
    });
  } catch (errore) {
    segnala(errore);
    modello.schermata = 'riprova';
    return mostra();
  }
  if (tavolo) return adotta(tavolo.stato);
  modello.schermata = 'inizio';
  modello.messaggio = 'Tavolo non trovato';
  mostra();
}

azioni.riprova = parti;
// tornando sulla scheda, la chat aperta vale come letta
document.addEventListener('visibilitychange', () => chat.aperta && mostraChat());
parti();
