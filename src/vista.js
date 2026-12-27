import { componi, eMatta, seme, valore } from './regole.js';

const SEMI = { C: ['cuori', '♥'], Q: ['quadri', '♦'], F: ['fiori', '♣'], P: ['picche', '♠'] };
const FIGURE = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
const PAROLE = { 1: 'Asso', 11: 'Fante', 12: 'Donna', 13: 'Re' };

const nomeCarta = c => c[0] === 'J' ? 'Jolly' : `${PAROLE[valore(c)] ?? valore(c)} di ${SEMI[seme(c)][0]}`;

// i testi passano solo da textContent: i nomi dei giocatori non diventano mai HTML
export function el(tag, attributi = {}, ...figli) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attributi)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...figli.flat().filter(f => f != null && f !== false));
  return e;
}

// data-k ritrova il fuoco dopo il ridisegno
const bottone = (k, testo, onclick, attributi = {}) =>
  el('button', { type: 'button', 'data-k': k, onclick, ...attributi }, testo);

function carta(c, { tag = 'span', matta = false, classi = '', ...attributi } = {}) {
  const jolly = c[0] === 'J';
  const [nome, simbolo] = jolly ? ['jolly', ''] : SEMI[seme(c)];
  const v = jolly ? '★' : FIGURE[valore(c)] ?? String(valore(c));
  const g = simbolo && `${simbolo}\uFE0E`;
  const nascosto = { 'aria-hidden': 'true' };
  return el(tag, {
    class: `carta ${nome} ${matta ? 'matta' : ''} ${v === '10' ? 'dieci' : ''} ${classi}`,
    'aria-label': nomeCarta(c), role: tag === 'span' ? 'img' : null, ...attributi,
  },
  el('span', { class: 'ang', ...nascosto }, el('span', {}, v), el('span', {}, g)),
  el('span', { class: 'centrale', ...nascosto }, jolly ? 'JOLLY' : /[JQK]/.test(v) ? v : g));
}

/* ---------- trascinamento e tastiera sulla mano ---------- */

let gesto = null;     // pressione in corso su una carta
let soppresso = false; // il clic che segue un trascinamento non seleziona
let inAttesa = null;   // ridisegno arrivato durante un trascinamento
let comandi;

function trascina() {
  gesto.attivo = true;
  soppresso = true;
  document.querySelector(`.carte [data-carta="${gesto.carta}"]`)?.classList.add('trascina');
}

function fineGesto() {
  clearTimeout(gesto?.timer);
  gesto = null;
  // dopo il clic: ridisegnare durante il rilascio lo farebbe perdere
  if (inAttesa) setTimeout(() => inAttesa && disegna(...inAttesa));
}

function premuta(e) {
  if (!e.isPrimary) return; // un secondo dito non interrompe il gesto
  soppresso = false;
  if (gesto) fineGesto(); // rilascio mai arrivato
  const bersaglio = e.target.closest('.carte [data-carta]');
  if (!bersaglio || e.button > 0) return;
  gesto = { id: e.pointerId, carta: bersaglio.dataset.carta, x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse', attivo: false };
  if (!gesto.mouse) gesto.timer = setTimeout(trascina, 300);
}

function mossa(e) {
  if (gesto?.id !== e.pointerId || gesto.scorre) return;
  if (gesto.mouse && !e.buttons) return rilascio(e); // il rilascio non è mai arrivato
  const dx = e.clientX - gesto.x, dy = e.clientY - gesto.y;
  const lontano = Math.hypot(dx, dy) > (gesto.mouse ? 6 : 8);
  if (!gesto.attivo) {
    if (!lontano) return;
    if (!gesto.mouse) { // prima dei 300 ms è scorrimento: il gesto finisce col rilascio
      clearTimeout(gesto.timer);
      gesto.scorre = true;
      return;
    }
    trascina();
  }
  gesto.mosso ||= lontano;
  const zona = document.querySelector('.carte');
  const area = zona.getBoundingClientRect();
  const prima = zona.scrollTop;
  if (e.clientY < area.top + 24) zona.scrollTop -= 8;
  else if (e.clientY > area.bottom - 24) zona.scrollTop += 8;
  gesto.y -= zona.scrollTop - prima;
  const presa = zona.querySelector('.trascina');
  if (presa) presa.style.transform = `translate(${dx}px,${e.clientY - gesto.y}px)`;
}

// la carta la cui parte visibile sta sotto il punto (quelle dopo la coprono a destra e sotto),
// altrimenti la più vicina: valgono anche gli spazi fra le carte e la coda
function sotto(carte, x, y) {
  const visibili = carte.map((r, i) => {
    const dopo = carte[i + 1];
    const destra = dopo && Math.abs(dopo.top - r.top) < r.height / 2 ? Math.min(r.right, dopo.left) : r.right;
    const fondo = Math.min(r.bottom, ...carte.filter(s => s.top > r.top + r.height / 2).map(s => s.top));
    return { r, destra, fondo };
  });
  const dentro = visibili.findIndex(v => x >= v.r.left && x < v.destra && y >= v.r.top && y < v.fondo);
  if (dentro >= 0) return dentro;
  const distanze = visibili.map(v => Math.hypot(x - (v.r.left + v.destra) / 2, y - (v.r.top + v.fondo) / 2));
  return distanze.indexOf(Math.min(...distanze));
}

function rilascio(e) {
  if (gesto?.id !== e.pointerId) return;
  const { attivo, mosso, carta: presa } = gesto;
  const zona = document.querySelector('.carte');
  let indice = -1;
  // prima si toglie lo spostamento: le carte si misurano al loro posto
  zona?.querySelector('.trascina')?.removeAttribute('style');
  if (attivo && zona && e.type === 'pointerup') {
    const area = zona.getBoundingClientRect();
    if (e.clientY >= area.top && e.clientY <= area.bottom && e.clientX >= area.left && e.clientX <= area.right) {
      indice = sotto([...zona.children].map(c => c.getBoundingClientRect()), e.clientX, e.clientY);
      if (zona.children[indice].dataset.carta === presa) indice = -1;
    }
  }
  zona?.querySelector('.trascina')?.classList.remove('trascina');
  fineGesto();
  if (indice >= 0) comandi.sposta(presa, indice);
  // pressione lunga ma ferma: vale come un tocco
  else if (attivo && !mosso && e.type === 'pointerup') comandi.tocca(presa);
}

function tasto(e) {
  const passo = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
  const bersaglio = e.target.closest?.('.carte [data-carta]');
  if (!e.altKey || !passo || !bersaglio) return;
  e.preventDefault();
  const tutte = [...bersaglio.parentElement.children];
  const indice = tutte.indexOf(bersaglio) + passo;
  if (indice >= 0 && indice < tutte.length) comandi.sposta(bersaglio.dataset.carta, indice);
}

function ascolta(schermo) {
  addEventListener('pointerdown', premuta, true);
  addEventListener('pointermove', mossa);
  addEventListener('pointerup', rilascio);
  addEventListener('pointercancel', rilascio);
  addEventListener('keydown', tasto);
  // si ricalcola solo la misura: ridisegnare tutto toglierebbe il fuoco a chi scrive.
  // Osserva lo schermo e non la finestra: anche la chat di lato restringe il tavolo
  new ResizeObserver(() => {
    const tavolo = schermo.querySelector('.tavolo');
    if (tavolo) adatta(tavolo);
  }).observe(schermo);
  // registrato subito: a gesto iniziato non si può più fermare lo scorrimento
  addEventListener('touchmove', e => { if (gesto?.attivo) e.preventDefault(); }, { passive: false });
  addEventListener('contextmenu', e => { if (e.target.closest('.mano')) e.preventDefault(); });
  addEventListener('click', e => {
    if (soppresso && e.detail && e.target.closest('.carte')) e.stopPropagation();
  }, true);
}

/* ---------- schermate ---------- */

function campoNome(m, a) {
  return el('label', {}, 'Il tuo nome', el('input', {
    'data-k': 'nome', value: m.nome, maxlength: '16', autocomplete: 'nickname',
    oninput: e => a.nome(e.target.value),
  }));
}

function inizio(m, a) {
  return el('form', { class: 'pannello', onsubmit: e => { e.preventDefault(); a.crea(); } },
    el('h1', {}, 'Burraco'),
    campoNome(m, a),
    el('label', {}, 'Giocatori', el('select', { 'data-k': 'giocatori', onchange: e => a.giocatori(Number(e.target.value)) },
      [[4, '4, a coppie'], [2, '2, uno contro uno']].map(([n, t]) => el('option', { value: n, selected: n === m.giocatori }, t)))),
    el('label', {}, 'Traguardo', el('select', { 'data-k': 'traguardo', onchange: e => a.traguardo(Number(e.target.value)) },
      [505, 1005, 1505, 2005].map(t => el('option', { value: t, selected: t === m.traguardo }, `${t} punti`)))),
    el('button', { class: 'primo', 'data-k': 'crea' }, 'Crea tavolo'));
}

function attesa(m, a) {
  const { stato, posto } = m;
  const sedia = i => {
    const g = stato.giocatori[i];
    if (!g) return bottone(`posto${i}`, 'Siediti', () => a.siedi(i), { class: 'posto libero', 'aria-label': `Siediti al posto ${i + 1}` });
    const dentro = [
      el('span', { class: 'nome' }, i === posto ? `${g.nome} (tu)` : g.nome),
      i === stato.host && el('small', {}, 'ha creato il tavolo'),
    ];
    // chi non è seduto può riprendersi un posto, per esempio da un altro browser
    if (posto !== null) return el('div', { class: 'posto' }, dentro);
    return bottone(`posto${i}`, dentro, () => a.chiedi(i), { class: 'posto', 'aria-pressed': String(m.conferma === i) });
  };
  const quanti = stato.giocatori.length;
  const [ignoto, mio, altrui] = quanti === 2 ? ['Giocatore', 'Il tuo posto', 'Avversario'] : ['Coppia', 'La tua coppia', 'Avversari'];
  const titolo = c => posto === null ? `${ignoto} ${c ? 'B' : 'A'}` : c === posto % 2 ? mio : altrui;
  const presenti = stato.giocatori.filter(Boolean).length;
  const prima = posto === null ? 0 : posto % 2;
  return el('div', { class: 'pannello' },
    el('h1', {}, 'Tavolo da burraco'),
    el('p', {}, `Traguardo ${stato.traguardo} · ${presenti} di ${quanti} seduti`),
    campoNome(m, a),
    [prima, 1 - prima].map(c => el('section', { class: `coppia coppia${c}` },
      el('h2', {}, titolo(c)), el('div', { class: 'posti' }, [...stato.giocatori.keys()].filter(i => i % 2 === c).map(sedia)))),
    posto === null && presenti > 0 && el('p', {}, 'Sei già seduto con un altro browser? Tocca il tuo nome.'),
    posto === null && conferma(m, a),
    bottone('copia', 'Copia link', a.copia),
    el('p', { class: 'link' }, m.link),
    posto === stato.host && presenti === quanti && bottone('inizia', 'Inizia', a.inizia, { class: 'primo' }),
    posto !== null && !(posto === stato.host && presenti === quanti)
      && el('p', {}, presenti < quanti ? 'In attesa degli altri giocatori…' : `In attesa che ${stato.giocatori[stato.host].nome} inizi…`));
}

function conferma(m, a) {
  const g = m.stato.giocatori[m.conferma];
  return g && el('div', { class: 'conferma' },
    el('p', {}, `Giochi al posto di ${g.nome} da questo dispositivo?`),
    bottone('sonoio', 'Sono io', a.sonoIo, { class: 'primo' }));
}

function rientro(m, a) {
  return el('div', { class: 'pannello' },
    el('h1', {}, 'Partita in corso'),
    el('p', {}, 'Se sei uno di questi giocatori, tocca il tuo nome.'),
    el('div', { class: 'posti' }, m.stato.giocatori.map((g, i) =>
      bottone(`posto${i}`, g.nome, () => a.chiedi(i), { class: 'posto', 'aria-pressed': String(m.conferma === i) }))),
    conferma(m, a));
}

const conSegno = n => n > 0 ? `+${n}` : String(n);

function tabella(m) {
  const { stato, posto } = m;
  const noi = posto % 2;
  const squadre = [noi, 1 - noi];
  const voci = stato.storico.at(-1);
  const riga = (titolo, valori, classe) => el('tr', { class: classe }, el('th', { scope: 'row' }, titolo), valori.map(v => el('td', {}, v)));
  return el('table', {},
    el('thead', {}, el('tr', {}, el('td'), squadre.map((c, i) => el('th', { scope: 'col' }, lati(stato)[i], el('small', {}, nomi(stato, c)))))),
    el('tbody', {},
      [['Burrachi', 'burrachi'], ['Carte in tavola', 'carte'], ['Chiusura', 'chiusura'], ['Pozzetto', 'pozzetto'], ['Carte in mano', 'mano']]
        .map(([titolo, k]) => riga(titolo, squadre.map(c => conSegno(voci[c][k])))),
      riga('Totale smazzata', squadre.map(c => conSegno(voci[c].totale)), 'somma'),
      riga(`Punti (traguardo ${stato.traguardo})`, squadre.map(c => stato.punti[c]), 'somma')));
}

const nomi = (stato, c) => stato.giocatori.filter((_, i) => i % 2 === c).map(g => g.nome).join(' e ');
// come si chiamano la propria squadra e l'altra
const lati = stato => stato.giocatori.length === 2 ? ['Tu', 'Avv.'] : ['Noi', 'Loro'];

function fine(m, a) {
  const { stato } = m;
  const finita = stato.fase === 'finePartita';
  return el('div', { class: 'pannello' },
    el('h1', {}, finita ? `${stato.giocatori.length === 2 ? 'Vince' : 'Vincono'} ${nomi(stato, stato.punti[0] > stato.punti[1] ? 0 : 1)}` : 'Fine smazzata'),
    stato.chiusoDa !== null
      ? el('p', {}, `Ha chiuso ${stato.giocatori[stato.chiusoDa].nome}.`)
      : el('p', {}, 'Tallone esaurito: nessuno ha chiuso.'),
    tabella(m),
    finita
      ? bottone('nuovo', 'Nuovo tavolo', a.nuovoTavolo, { class: 'primo' })
      : bottone('prossima', 'Prossima smazzata', a.prossima, { class: 'primo' }));
}

// dalla seconda smazzata i totali aprono il dettaglio della precedente
function intestazione(m, a) {
  const { stato, posto } = m;
  const noi = posto % 2;
  const punti = (titolo, c) => el('div', {}, el('span', {}, titolo), el('b', {}, String(stato.punti[c])));
  const totali = [punti(lati(stato)[0], noi), el('span', {}, `Traguardo ${stato.traguardo}`), punti(lati(stato)[1], 1 - noi)];
  if (!stato.storico.length) return el('header', { class: 'punti' }, totali);
  return el('header', { class: 'punti' },
    bottone('punti', totali, a.dettaglio, {
      class: 'totali', 'aria-expanded': String(m.dettaglio),
      'aria-label': `Punti: ${stato.giocatori.length === 2 ? 'tu' : 'noi'} ${stato.punti[noi]}, ${stato.giocatori.length === 2 ? 'avversario' : 'loro'} ${stato.punti[1 - noi]}, traguardo ${stato.traguardo}. ${m.dettaglio ? 'Chiudi' : 'Mostra'} l'ultima smazzata`,
    }),
    m.dettaglio && el('div', { class: 'dettaglio' }, tabella(m)));
}

function giocatore(m, i, dove) {
  const g = m.stato.giocatori[i];
  const n = m.stato.mani[i].length;
  return el('div', { class: `gioc ${dove} ${m.stato.turno === i ? 'di-turno' : ''}` },
    el('div', {}, el('span', { class: 'nome' }, g.nome), el('small', {}, m.stato.giocatori.length === 2 ? 'avversario' : dove === 'fronte' ? 'in coppia con te' : 'avversari')),
    el('div', { class: 'dorsi', 'aria-hidden': 'true' }, Array.from({ length: Math.min(n, 6) }, () => el('i'))),
    el('span', { class: 'conta', 'aria-label': `${n} carte` }, String(n)));
}

function combinazione(m, a, gioco, i, mio) {
  const tipo = gioco.carte.length < 7 ? '' : gioco.matta ? 'sporco' : 'pulito';
  const accetta = mio && m.selezione.size > 0 && m.stato.turno === m.posto && m.stato.passo === 'gioca'
    && componi([...gioco.carte, ...m.selezione]) !== null;
  const contenuto = [
    el('span', { class: 'fila' }, gioco.carte.map(c => carta(c, { matta: c === gioco.matta }))),
    tipo && el('em', {}, tipo === 'pulito' ? 'Pulito' : 'Sporco'),
    accetta && el('span', { class: 'qui' }, 'Aggiungi qui'),
  ];
  const attributi = { class: `comb ${tipo} ${accetta ? 'accetta' : ''}` };
  if (!mio) return el('div', { ...attributi, role: 'group' }, contenuto);
  const descrizione = `${accetta ? 'Aggiungi qui. ' : ''}Gioco${tipo ? ` ${tipo}` : ''}: ${gioco.carte.map(nomeCarta).join(', ')}`;
  return bottone(`gioco${i}`, contenuto, () => m.selezione.size && a.attacca(i), { ...attributi, 'aria-label': descrizione });
}

function tavolo(m, a) {
  const { stato, posto } = m;
  const noi = posto % 2;
  const mioTurno = stato.turno === posto;
  const duello = stato.giocatori.length === 2;
  const pozzetti = stato.pozzetti.filter(p => p.length).length;
  const zona = (c, classe, titolo) => el('section', { class: `zona ${classe}`, 'data-s': classe },
    el('h2', {}, titolo),
    el('div', { class: 'combi' }, stato.giochi[c].map((g, i) => combinazione(m, a, g, i, c === noi))));
  const cima = stato.scarti.at(-1);
  const suggerisci = mioTurno && !m.occupato;
  const pesca = suggerisci && stato.passo === 'pesca';
  const invitoTallone = pesca && 'Pesca';
  const invitoScarti = pesca ? cima && 'Raccogli' : suggerisci && m.selezione.size === 1 && 'Scarta qui';
  const primaDi = invito => invito ? `${invito}. ` : '';
  // l'invito prende il posto della scritta sotto la pila: non sposta e non copre niente
  const scritta = (nome, invito, conto = '') => el('span', {}, invito ? el('span', { class: 'qui' }, invito) : nome, conto);
  return el('main', { class: `tavolo ${duello ? 'duello' : ''} ${m.occupato ? 'occupato' : ''}`, 'aria-busy': String(m.occupato) },
    intestazione(m, a),
    duello ? giocatore(m, 1 - posto, 'fronte') : [
      giocatore(m, (posto + 2) % 4, 'fronte'),
      giocatore(m, (posto + 1) % 4, 'sinistra'),
      giocatore(m, (posto + 3) % 4, 'destra'),
    ],
    el('section', { class: 'centro' },
      el('div', { class: 'mazzi' },
        el('div', { class: 'mazzo' },
          bottone('tallone', el('span', { class: 'dorso' }, String(stato.tallone.length)), a.pesca,
            { class: `pila ${invitoTallone ? 'invita' : ''}`, 'aria-label': `${primaDi(invitoTallone)}Pesca dal tallone, ${stato.tallone.length} carte` }),
          scritta('Tallone', invitoTallone)),
        el('div', { class: 'mazzo scartati' },
          bottone('scarti', el('span', { class: 'fila' }, stato.scarti.map(c => carta(c, { 'aria-hidden': 'true' }))), a.scarti,
            { class: `pila ${invitoScarti ? 'invita' : ''}`, 'data-s': 'scarti', 'data-n': stato.scarti.length, 'aria-label': `${primaDi(invitoScarti)}Scarti, ${stato.scarti.length} carte: ${stato.scarti.map(nomeCarta).join(', ')}${cima ? `. In cima ${nomeCarta(cima)}` : ''}` }),
          scritta('Scarti', invitoScarti, ` (${stato.scarti.length})`)),
        el('div', { class: 'mazzo pozz' },
          el('div', { class: 'pila' }, Array.from({ length: pozzetti }, () => el('span', { class: 'dorso' }))),
          `Pozzetti: ${pozzetti}`)),
      stato.ultima && el('p', { class: 'ultima' }, `Ultima mossa: ${stato.ultima.testo}`)),
    el('div', { class: 'giochi' }, zona(noi, 'noi', duello ? 'I tuoi' : 'Noi'), zona(1 - noi, 'loro', duello ? 'Avversario' : 'Loro')),
    el('div', { class: 'azioni' },
      bottone('cala', 'Cala', a.cala, { class: 'primo' }),
      bottone('annulla', 'Annulla', a.annulla),
      bottone('ordina', `Ordina: ${m.ordine === 'mano' ? 'a mano' : m.ordine}`, a.ordina)),
    el('section', { class: `mano ${mioTurno ? 'mia' : ''}` },
      el('div', { class: 'turno' },
        el('b', {}, mioTurno ? `Tocca a te, ${stato.giocatori[posto].nome}` : `Tocca a ${stato.giocatori[stato.turno].nome}`),
        el('span', { class: 'nota' },
          m.mano.some(c => m.nuove.has(c)) && [el('i'), 'appena pescate · '],
          `${m.mano.length} carte`)),
      el('div', { class: 'carte', 'data-s': 'carte' }, m.mano.map(c => carta(c, {
        tag: 'button', type: 'button', matta: eMatta(c),
        classi: `${m.selezione.has(c) ? 'sel' : ''} ${m.nuove.has(c) ? 'nuova' : ''}`,
        'aria-pressed': String(m.selezione.has(c)), 'data-carta': c, 'data-k': c,
        onclick: () => a.tocca(c),
      })))));
}

function contenuto(m, a) {
  if (m.schermata === 'errore') return null;
  if (m.schermata === 'carica') return el('p', { class: 'pannello' }, 'Carico il tavolo…');
  if (m.schermata === 'riprova') return el('div', { class: 'pannello' }, bottone('riprova', 'Riprova', a.riprova, { class: 'primo' }));
  if (m.schermata === 'inizio') return inizio(m, a);
  if (m.stato.fase === 'attesa') return attesa(m, a);
  if (m.posto === null) return rientro(m, a);
  return m.stato.fase === 'gioco' ? tavolo(m, a) : fine(m, a);
}

// da PC la mano che non sta in fila si sovrappone; di ogni carta resta scoperto almeno l'indice (.51 w)
function disponi(mano) {
  mano.removeAttribute('style');
  const n = mano.children.length;
  if (innerWidth < 1100 || !n) return;
  let w = mano.firstElementChild.offsetWidth;
  const largo = mano.clientWidth - 12; // il padding orizzontale
  let perRiga = n;
  const alto = Math.max(innerHeight * .4, 262); // come il max-height di .mano
  // meglio una fila con carte un po' più strette (non sotto gli 84px) che due file
  const inFila = Math.floor(largo / (1 + .51 * (n - 1)));
  if (inFila >= 84) {
    if (inFila < w) mano.style.setProperty('--w', `${w = inFila}px`);
  } else {
    // più file: la carta si stringe, fino a 84px, per tenerne due nel 40% dell'altezza
    w = Math.max(84, Math.min(w, Math.floor((alto - 56) / 2.45)));
    mano.style.setProperty('--w', `${w}px`);
    perRiga = Math.max(1, Math.min(Math.ceil(n / 2), Math.floor((largo - w) / (w * .51)) + 1));
    // le file si accavallano quanto basta, lasciando fuori l'indice anche sotto una carta alzata
    const h = w * 1.45;
    const passo = Math.max(w, Math.min(h + 12, alto - 56 - h));
    mano.style.gridAutoRows = `${passo}px`;
    mano.style.paddingBottom = `${Math.max(0, h - passo) + 6}px`;
  }
  const passo = Math.min(w + 6, (largo - w) / Math.max(1, perRiga - 1));
  mano.style.gridTemplateColumns = [...Array(perRiga - 1).fill(`${passo}px`), `${w}px`].join(' ');
  // il simbolo in basso a destra di una carta coperta sarebbe solo un frammento
  const carte = [...mano.children];
  carte.forEach((c, i) => c.classList.toggle('coperta', carte.slice(i + 1).some(d =>
    d.offsetTop < c.offsetTop + c.offsetHeight - 2
    && d.offsetLeft < c.offsetLeft + w - 6 && d.offsetLeft + w > c.offsetLeft + w / 2)));
}

// carte grandi finché c'è posto: si riducono solo quando i giochi non ci stanno
function adatta(tavolo) {
  const largo = innerWidth >= 1100;
  const mano = tavolo.querySelector('.carte');
  disponi(mano); // per prima: la sua altezza decide quanto resta ai giochi
  const giochi = tavolo.querySelector('.giochi');
  const zone = [...giochi.children];
  const massima = largo ? Math.max(92, mano.firstElementChild?.offsetWidth ?? 0) : innerWidth >= 800 ? 92 : 56;
  for (let w = massima; ; w -= 2) {
    giochi.style.setProperty('--w', `${w}px`);
    if (w <= 28 || zone.every(z => z.scrollHeight <= z.clientHeight && z.scrollWidth <= z.clientWidth)) break;
  }
  // da PC anche gli scarti stanno a ventaglio nella colonna: si devono leggere tutti
  const scarti = tavolo.querySelector('[data-s="scarti"]');
  scarti.style.removeProperty('--w');
  // passando fra PC e telefono la pila cambia verso: si riparte dall'ultima carta
  const cambiata = scarti.dataset.largo !== String(largo);
  scarti.dataset.largo = largo;
  if (!largo) {
    if (cambiata) scarti.scrollLeft = scarti.scrollWidth;
    return;
  }
  // nelle colonne strette si parte più piccoli, per averne quattro o più per fila
  for (let w = Math.min(80, Math.floor(scarti.clientWidth / 3.6)); ; w -= 2) {
    scarti.style.setProperty('--w', `${w}px`);
    if (w <= 32 || scarti.scrollHeight <= scarti.clientHeight) break;
  }
  scarti.scrollTop = scarti.scrollHeight; // se proprio scorre, si parte dall'ultima carta
}

// il campo del nome non si ricrea: chi sta scrivendo perderebbe fuoco, cursore e tastiera
function rimpiazza(schermo, nuovo) {
  const campo = schermo.querySelector('input')?.parentElement;
  const gemello = nuovo?.querySelector('input')?.parentElement;
  const vecchio = campo?.parentElement;
  if (!gemello || vecchio?.tagName !== nuovo.tagName) return schermo.replaceChildren(nuovo ?? '');
  const figli = [...nuovo.childNodes];
  const i = figli.indexOf(gemello);
  for (const f of [...vecchio.childNodes]) if (f !== campo) f.remove();
  campo.before(...figli.slice(0, i));
  campo.after(...figli.slice(i + 1));
}

export function disegna(radice, modello, azioni) {
  // sostituire la carta sotto il dito annullerebbe la pressione o il trascinamento
  if (gesto) {
    inAttesa = [radice, modello, azioni];
    return;
  }
  inAttesa = null;
  if (!comandi) {
    radice.append(el('div'), el('p', { class: 'avviso', 'aria-live': 'polite' }));
    ascolta(radice.firstElementChild);
  }
  comandi = azioni;
  const [schermo, avviso] = radice.children;

  const fuoco = document.activeElement?.dataset.k;
  const visti = new Set([...schermo.querySelectorAll('[data-id]')].map(e => e.dataset.id));
  // una pila disposta per l'altra larghezza non ha una posizione da ricordare
  const scorrimenti = [...schermo.querySelectorAll('[data-s]')]
    .filter(e => !e.dataset.largo || e.dataset.largo === String(innerWidth >= 1100))
    .map(e => [e.dataset.s, e.scrollTop, e.scrollLeft, e.dataset.n]);

  rimpiazza(schermo, contenuto(modello, azioni));
  if (avviso.textContent !== modello.messaggio) avviso.textContent = modello.messaggio;
  avviso.classList.toggle('fisso', modello.schermata === 'errore');

  // entrano con un'animazione solo le carte che prima non c'erano in quella zona
  for (const e of schermo.querySelectorAll('.carta')) {
    e.dataset.id = `${e.closest('.carte, .giochi, .mazzi')?.className}:${e.getAttribute('aria-label')}`;
    if (visti.size && !visti.has(e.dataset.id)) e.classList.add('entra');
  }
  const nuovo = schermo.querySelector('.tavolo');
  if (nuovo) adatta(nuovo);
  // gli scarti partono dall'ultima carta (adatta), finché non cambiano il resto resta dov'era
  for (const [s, top, left, n] of scorrimenti) {
    const e = schermo.querySelector(`[data-s="${s}"]`);
    if (!e || e.dataset.n !== n) continue;
    e.scrollTop = top;
    e.scrollLeft = left;
  }
  const attivo = fuoco && schermo.querySelector(`[data-k="${fuoco}"]`);
  if (attivo && attivo !== document.activeElement) attivo.focus({ preventScroll: true });
}
