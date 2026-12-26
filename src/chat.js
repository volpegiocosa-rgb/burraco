import { el } from './vista.js';

const FRASI = ['Bravo!', 'Tocca a te', 'Un attimo', 'Che sfortuna!'];

// i nodi si creano una volta sola: bozza, cursore e fuoco restano mentre il tavolo si ridisegna
let nodi, azioni, timer;
let lato; // da questa larghezza il pannello sta di fianco al tavolo, non sopra
let visto; // id più recente già passato di qui; prima dello storico è undefined

const inFondo = () => nodi.lista.scrollHeight - nodi.lista.scrollTop - nodi.lista.clientHeight < 8;
const scendi = () => { nodi.lista.scrollTop = nodi.lista.scrollHeight; };

async function invia(testo) {
  testo = testo.trim();
  if (!testo) return;
  const riuscito = await azioni.scriviChat(testo);
  // undefined: un altro invio è in corso, non si tocca niente
  if (riuscito === true && nodi.campo.value.trim() === testo) nodi.campo.value = '';
  if (riuscito === false && !nodi.campo.value) nodi.campo.value = testo;
}

// su smartphone i pulsanti non devono togliere il fuoco al campo, o si chiude la tastiera
const tieniFuoco = e => e.preventDefault();

function crea(radice) {
  const conto = el('b', { 'aria-hidden': 'true' });
  const apri = el('button', { type: 'button', class: 'chat-apri', onclick: () => azioni.chat(nodi.pannello.hidden) }, 'Chat', conto);
  const chiudi = el('button', { type: 'button', 'aria-label': 'Chiudi la chat', onclick: () => azioni.chat(false) }, 'Chiudi');
  const lista = el('ul', { role: 'log', 'aria-label': 'Messaggi', tabindex: '0' });
  const stato = el('p', { class: 'chat-stato', role: 'status' });
  const turno = el('p', { class: 'chat-turno', role: 'status' });
  const errore = el('p', { class: 'chat-errore', role: 'alert' });
  const campo = el('input', { 'aria-label': 'Messaggio', placeholder: 'Scrivi…', maxlength: '200', autocomplete: 'off', enterkeyhint: 'send' });
  const manda = el('button', { class: 'primo', onmousedown: tieniFuoco }, 'Invia');
  const frasi = FRASI.map(f => el('button', { type: 'button', onmousedown: tieniFuoco, onclick: () => invia(f) }, f));
  const modulo = el('form', { onsubmit: e => { e.preventDefault(); invia(campo.value); } },
    el('div', { class: 'frasi' }, frasi),
    el('div', { class: 'riga' }, campo, manda));
  const pannello = el('section', { class: 'chat', role: 'dialog', 'aria-labelledby': 'chat-titolo', hidden: true },
    el('header', {}, el('h2', { id: 'chat-titolo' }, 'Chat'), turno, chiudi), stato, lista, errore, modulo);
  const nuovo = el('p', { class: 'chat-nuovo', 'aria-live': 'polite' });
  radice.before(apri); // sta in alto sullo schermo: viene per primo anche da tastiera
  radice.append(el('div', {}, nuovo, pannello));
  nodi = { apri, conto, chiudi, lista, stato, turno, errore, campo, modulo, pannello, nuovo, inviano: [...frasi, manda] };
  lato = matchMedia('(min-width:1100px)');
  lato.addEventListener('change', () => azioni.chat(!pannello.hidden));

  addEventListener('keydown', e => { if (e.key === 'Escape' && !pannello.hidden) azioni.chat(false); });
  // la tastiera a schermo non riduce 100dvh: il pannello segue l'area davvero visibile
  const area = globalThis.visualViewport;
  if (!area) return;
  const misura = () => {
    const fondo = inFondo();
    pannello.style.setProperty('--alto', `${area.height}px`);
    pannello.style.setProperty('--cima', `${area.offsetTop}px`);
    if (fondo) scendi();
  };
  area.addEventListener('resize', misura);
  area.addEventListener('scroll', misura);
  misura();
}

// aggiunge solo le righe nuove: rifare la lista farebbe rileggere tutto ai lettori di schermo
function elenca(messaggi, posto) {
  const righe = new Map([...nodi.lista.children].map(e => [e.dataset.id, e]));
  messaggi.forEach((m, i) => {
    const id = String(m.id);
    const riga = righe.get(id)
      ?? el('li', { class: m.posto === posto ? 'mio' : '', 'data-id': id }, el('b', {}, m.nome), el('span', {}, m.testo));
    righe.delete(id);
    if (nodi.lista.children[i] !== riga) nodi.lista.insertBefore(riga, nodi.lista.children[i] ?? null);
  });
  for (const riga of righe.values()) riga.remove();
}

// messaggi: undefined finché non sono letti, null se la chat non risponde
export function disegnaChat(radice, modello, comandi) {
  if (!nodi) crea(radice);
  azioni = comandi;
  const { messaggi, posto, aperta, nonLetti } = modello;
  const { apri, conto, chiudi, lista, stato, turno, errore, campo, modulo, pannello, nuovo, inviano } = nodi;
  const era = !pannello.hidden;
  const fondo = !era || inFondo();

  apri.hidden = posto === null;
  apri.setAttribute('aria-expanded', String(aperta));
  apri.setAttribute('aria-label', nonLetti ? `Chat, ${nonLetti} ${nonLetti === 1 ? 'messaggio non letto' : 'messaggi non letti'}` : 'Chat');
  conto.textContent = nonLetti || '';
  pannello.hidden = !aperta;
  // se copre il tavolo è modale; il pulsante, coperto, esce comunque dalla tabulazione
  const copre = aperta && !lato.matches;
  pannello.setAttribute('aria-modal', String(copre));
  radice.firstElementChild.inert = copre;
  apri.inert = aperta;
  const invito = copre && modello.turno ? 'Tocca a te' : '';
  if (turno.textContent !== invito) turno.textContent = invito;
  if (messaggi) elenca(messaggi, posto);
  // scritto solo a pannello aperto e solo se cambia: così viene annunciato una volta
  const nota = !aperta ? '' : messaggi === null ? 'Chat non disponibile' : messaggi?.length === 0 ? 'Nessun messaggio' : '';
  if (stato.textContent !== nota) stato.textContent = nota;
  if (errore.textContent !== modello.avviso) errore.textContent = modello.avviso;
  modulo.hidden = messaggi === null;
  modulo.setAttribute('aria-busy', String(modello.invio));
  // aria-disabled e non disabled: un tocco su un pulsante spento non deve chiudere la tastiera
  for (const b of inviano) b.setAttribute('aria-disabled', String(modello.invio));
  if (aperta && fondo) scendi();
  if (aperta && !era) (modulo.hidden ? chiudi : campo).focus();
  if (!aperta && era) apri.focus();

  // avviso sul tavolo: solo per messaggi altrui arrivati dopo lo storico
  if (messaggi) {
    const ultimo = visto === undefined ? null : messaggi.filter(m => m.id > visto && m.posto !== posto).at(-1);
    visto = messaggi.at(-1)?.id ?? visto ?? 0;
    if (ultimo && !aperta && posto !== null) {
      nuovo.textContent = `${ultimo.nome}: ${ultimo.testo}`;
      clearTimeout(timer);
      timer = setTimeout(() => { nuovo.textContent = ''; }, 4000);
    }
  }
  if (aperta || posto === null) nuovo.textContent = '';
}
