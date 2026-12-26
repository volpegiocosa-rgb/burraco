import { ErroreMossa } from './partita.js';

export class ErroreRete extends Error {
  name = 'ErroreRete';
}
export class ErroreConflitto extends Error {
  name = 'ErroreConflitto';
}

// SQLSTATE o PostgREST: il server è stato raggiunto e ha rifiutato. Senza risposta il codice manca, è vuoto o numerico
const DAL_SERVER = /^(PGRST\d+|(?!E)[0-9A-Z]{5})$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function chiama(client, funzione, argomenti) {
  let risposta;
  try {
    risposta = await client.rpc(funzione, argomenti).abortSignal(AbortSignal.timeout(10000));
  } catch (errore) {
    risposta = { error: errore };
  }
  if (risposta.error) {
    const messaggio = DAL_SERVER.test(risposta.error.code)
      ? 'Il server del gioco ha risposto con un errore, riprova più tardi'
      : 'Connessione assente, riprova';
    throw new ErroreRete(messaggio, { cause: risposta.error });
  }
  return risposta.data;
}

export function creaTavolo(client, stato) {
  return chiama(client, 'crea_tavolo', { p_stato: stato });
}

// nelle riletture in sottofondo la rete assente è normale: si riprova al giro dopo
function ignoraRete(errore) {
  if (!(errore instanceof ErroreRete)) throw errore;
}

// un errore di disegno non è un errore di rete
function mostra(fn, valore) {
  try {
    fn?.(valore);
  } catch (errore) {
    console.error(errore);
  }
}

// confronto senza badare all'ordine delle chiavi: jsonb lo cambia
const canonico = valore => JSON.stringify(valore, (_, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort()) : x);

export async function apriTavolo(client, id, suStato, suMessaggi) {
  if (!UUID.test(id)) return null;
  const leggi = () => chiama(client, 'leggi_tavolo', { p_id: id });
  const iniziale = await leggi();
  if (!iniziale) return null;

  let occupato = false;
  let chiuso = false;

  // le letture possono accavallarsi: si accetta solo una versione più nuova
  function adotta(letto) {
    if (chiuso || !letto || letto.versione <= tavolo.versione) return;
    tavolo.versione = letto.versione;
    tavolo.stato = letto.stato;
    mostra(suStato, tavolo.stato);
  }

  // la chat è indipendente dalle mosse: non blocca e non lancia mai. null = mai riuscita a leggerla
  async function leggiChat() {
    let letti;
    try {
      letti = await chiama(client, 'leggi_messaggi', { p_tavolo: id });
    } catch (errore) {
      ignoraRete(errore);
      if (tavolo.messaggi !== undefined) return;
      letti = null;
    }
    const ultimo = lista => lista?.at(-1)?.id ?? 0;
    // le letture possono accavallarsi: non si torna indietro
    if (chiuso || (letti && ultimo(letti) < ultimo(tavolo.messaggi))) return;
    if (JSON.stringify(letti) === JSON.stringify(tavolo.messaggi)) return;
    tavolo.messaggi = letti;
    mostra(suMessaggi, letti);
  }
  // testo non ancora confermato -> chiave: un nuovo tentativo non lo duplica.
  // Scade: più tardi lo stesso testo è un messaggio voluto, non va inghiottito
  const chiavi = new Map();

  const tavolo = {
    stato: iniziale.stato,
    versione: iniziale.versione,
    messaggi: undefined,

    async scrivi(posto, nome, testo) {
      let voce = chiavi.get(testo);
      if (!voce || Date.now() - voce.nata >= 60000) chiavi.set(testo, voce = { chiave: crypto.randomUUID(), nata: Date.now() });
      const { chiave } = voce;
      await chiama(client, 'scrivi_messaggio', { p_chiave: chiave, p_tavolo: id, p_posto: posto, p_nome: nome, p_testo: testo });
      chiavi.delete(testo);
      Promise.resolve(canale.send({ type: 'broadcast', event: 'chat', payload: {} })).catch(() => {});
      leggiChat(); // senza attendere: il messaggio è già salvato
    },

    async rileggi() {
      adotta(await leggi());
    },

    async invia(trasforma) {
      if (occupato) throw new ErroreMossa('Mossa in corso');
      occupato = true;
      try {
        const stato = trasforma(tavolo.stato);
        const base = tavolo.versione;
        let versione;
        try {
          versione = await chiama(client, 'aggiorna_tavolo', { p_id: id, p_versione: base, p_stato: stato });
        } catch (errore) {
          // il salvataggio può essere riuscito anche se la risposta si è persa
          await tavolo.rileggi().catch(ignoraRete);
          if (tavolo.versione !== base + 1 || canonico(tavolo.stato) !== canonico(stato)) throw errore;
          versione = base + 1;
        }
        if (versione === null) {
          await tavolo.rileggi().catch(ignoraRete);
          throw new ErroreConflitto('Il tavolo è cambiato nel frattempo, riprova');
        }
        // non si aspetta: la mossa è già salvata e chi perde l'avviso rilegge comunque
        Promise.resolve(canale.send({ type: 'broadcast', event: 'aggiornato', payload: { versione } })).catch(() => {});
        adotta({ versione, stato });
      } finally {
        occupato = false;
      }
    },

    chiudi() {
      chiuso = true;
      clearInterval(timer);
      clearInterval(timerChat);
      globalThis.document?.removeEventListener('visibilitychange', tornaVisibile);
      globalThis.removeEventListener?.('online', aggiornaTutto);
      client.removeChannel(canale);
    },
  };

  const aggiorna = () => { tavolo.rileggi().catch(ignoraRete); };
  const aggiornaTutto = () => { aggiorna(); leggiChat(); };
  const seVisibile = fn => () => { if (globalThis.document?.visibilityState !== 'hidden') fn(); };
  const tornaVisibile = seVisibile(aggiornaTutto);

  const canale = client.channel(`tavolo:${id}`)
    .on('broadcast', { event: 'aggiornato' }, ({ payload }) => {
      if (payload?.versione > tavolo.versione) aggiorna();
    })
    .on('broadcast', { event: 'chat' }, () => { leggiChat(); })
    .subscribe(esito => { if (esito === 'SUBSCRIBED') aggiornaTutto(); });
  const timer = setInterval(seVisibile(aggiorna), 5000);
  const timerChat = setInterval(seVisibile(leggiChat), 15000);
  if (globalThis.document) {
    document.addEventListener('visibilitychange', tornaVisibile);
    addEventListener('online', aggiornaTutto);
  }
  leggiChat();
  return tavolo;
}
