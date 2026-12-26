import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ErroreMossa, nuovoTavolo, siedi, avvia, applica } from '../src/partita.js';
import { creaTavolo, apriTavolo, ErroreRete, ErroreConflitto } from '../src/rete.js';

const INESISTENTE = '00000000-0000-4000-8000-000000000999';
const giri = () => new Promise(setImmediate);
const json = x => JSON.parse(JSON.stringify(x));

// database e Realtime in memoria, condivisi fra più client
function server() {
  const tavoli = new Map();
  const canali = new Set();
  const chiamate = [];
  const inviati = [];
  const messaggi = [];
  // funzione -> 'errore' | 'eccezione' | 'dopo' (salva, poi si perde la risposta)
  const guasti = {};
  const funzioni = {
    crea_tavolo({ p_stato }) {
      const id = `00000000-0000-4000-8000-${String(tavoli.size + 1).padStart(12, '0')}`;
      tavoli.set(id, { versione: 0, stato: json(p_stato) });
      return id;
    },
    leggi_tavolo: ({ p_id }) => tavoli.has(p_id) ? json(tavoli.get(p_id)) : null,
    aggiorna_tavolo({ p_id, p_versione, p_stato }) {
      if (tavoli.get(p_id)?.versione !== p_versione) return null;
      tavoli.set(p_id, { versione: p_versione + 1, stato: json(p_stato) });
      return p_versione + 1;
    },
    scrivi_messaggio({ p_chiave, p_tavolo, p_posto, p_nome, p_testo }) {
      if (!messaggi.some(m => m.chiave === p_chiave))
        messaggi.push({ id: messaggi.length + 1, chiave: p_chiave, tavolo: p_tavolo, posto: p_posto, nome: p_nome, testo: p_testo });
      return null;
    },
    leggi_messaggi: ({ p_tavolo }) => messaggi.filter(m => m.tavolo === p_tavolo).map(({ id, posto, nome, testo }) => ({ id, posto, nome, testo })),
  };
  function esegui(nome, argomenti) {
    chiamate.push(nome);
    const guasto = guasti[nome];
    if (guasto === 'eccezione') throw new TypeError('fetch failed');
    if (guasto === 'errore') return { data: null, error: { message: 'offline' } };
    const data = funzioni[nome](argomenti);
    return guasto === 'dopo' ? { data: null, error: { message: 'persa' } } : { data, error: null };
  }
  const client = () => ({
    rpc: (nome, argomenti) => ({ abortSignal: async () => esegui(nome, argomenti) }),
    channel(nome) {
      const canale = {
        nome,
        eventi: {},
        on(tipo, { event }, fn) { canale.eventi[event] = fn; return canale; },
        ricevi: m => canale.eventi[m.event ?? 'aggiornato']?.(m),
        subscribe(fn) { canale.stato = fn; canali.add(canale); return canale; },
        async send(messaggio) {
          inviati.push({ nome, ...messaggio });
          for (const altro of canali) if (altro !== canale && altro.nome === nome) altro.ricevi(messaggio);
          return 'ok';
        },
      };
      return canale;
    },
    removeChannel: canale => canali.delete(canale),
  });
  const letture = () => chiamate.filter(x => x === 'leggi_tavolo').length;
  return { client, tavoli, canali, chiamate, inviati, guasti, letture, messaggi };
}

const attesa = () => nuovoTavolo(2005, 'Anna', 't0');

async function apri(t, srv, id) {
  const visti = [];
  const chat = [];
  const tavolo = await apriTavolo(srv.client(), id, st => visti.push(st), m => chat.push(m));
  t.after(() => tavolo.chiudi());
  return { tavolo, visti, chat };
}

async function nuovo(t, stato = attesa()) {
  const srv = server();
  const id = await creaTavolo(srv.client(), stato);
  return { srv, id, ...await apri(t, srv, id) };
}

const siediti = (posto, nome, token) => st => siedi(st, posto, nome, token);

test('tavolo inesistente', async () => {
  assert.equal(await apriTavolo(server().client(), INESISTENTE, () => {}), null);
});

test('id che non è un uuid: null senza chiamare il database', async () => {
  const srv = server();
  for (const id of ['', 'abc', null, undefined, `${INESISTENTE}0`])
    assert.equal(await apriTavolo(srv.client(), id, () => {}), null);
  assert.deepEqual(srv.chiamate, []);
});

test('creaTavolo e apriTavolo senza rete: ErroreRete', async () => {
  const srv = server();
  for (const guasto of ['errore', 'eccezione']) {
    srv.guasti.crea_tavolo = srv.guasti.leggi_tavolo = guasto;
    await assert.rejects(creaTavolo(srv.client(), attesa()), errore =>
      errore instanceof ErroreRete && errore.cause.message === (guasto === 'errore' ? 'offline' : 'fetch failed'));
    await assert.rejects(apriTavolo(srv.client(), INESISTENTE, () => {}), ErroreRete);
  }
});

test('invia riuscito', async t => {
  const { srv, id, tavolo, visti } = await nuovo(t);
  const altro = await apri(t, srv, id);
  assert.equal(tavolo.versione, 0);
  assert.equal(visti.length, 0);
  await tavolo.invia(siediti(1, 'Bruno', 't1'));
  await giri();
  assert.equal(tavolo.versione, 1);
  assert.equal(tavolo.stato.giocatori[1].nome, 'Bruno');
  assert.deepEqual(visti, [tavolo.stato]);
  assert.deepEqual(srv.inviati, [{ nome: `tavolo:${id}`, type: 'broadcast', event: 'aggiornato', payload: { versione: 1 } }]);
  assert.deepEqual(altro.visti, [tavolo.stato]);
  assert.equal(altro.tavolo.versione, 1);
});

test('trasforma lancia ErroreMossa', async t => {
  const { srv, tavolo } = await nuovo(t);
  await assert.rejects(tavolo.invia(st => avvia(st, 't0')), { name: 'ErroreMossa', message: 'Servono 4 giocatori' });
  assert.ok(!srv.chiamate.includes('aggiorna_tavolo'));
  await tavolo.invia(siediti(1, 'Bruno', 't1'));
  assert.equal(tavolo.versione, 1);
});

test('rete persa in invia', async t => {
  const { srv, tavolo, visti } = await nuovo(t);
  const prima = tavolo.stato;
  for (const guasto of ['errore', 'eccezione']) {
    srv.guasti.aggiorna_tavolo = srv.guasti.leggi_tavolo = guasto;
    await assert.rejects(tavolo.invia(siediti(1, 'Bruno', 't1')), ErroreRete);
    assert.equal(tavolo.stato, prima);
    assert.equal(tavolo.versione, 0);
  }
  assert.equal(visti.length, 0);
  assert.equal(srv.inviati.length, 0);
  delete srv.guasti.aggiorna_tavolo;
  delete srv.guasti.leggi_tavolo;
  await tavolo.invia(siediti(1, 'Bruno', 't1'));
  assert.equal(tavolo.versione, 1);
});

test('rete persa dopo il salvataggio', async t => {
  let pieno = attesa();
  for (const [i, nome] of ['Bruno', 'Carla', 'Dario'].entries()) pieno = siedi(pieno, i + 1, nome, `t${i + 1}`);
  const { srv, id, tavolo } = await nuovo(t, avvia(pieno, 't0'));
  const pesca = st => applica(st, 1, { tipo: 'pesca' });
  srv.guasti.aggiorna_tavolo = 'dopo';
  await tavolo.invia(pesca); // la rilettura mostra la mossa salvata: è fatta
  assert.equal(tavolo.versione, 1);
  assert.equal(srv.inviati.length, 1);
  assert.deepEqual(tavolo.stato, srv.tavoli.get(id).stato);
  delete srv.guasti.aggiorna_tavolo;
  await assert.rejects(tavolo.invia(pesca), { name: 'ErroreMossa', message: 'Hai già pescato' });
  assert.equal(srv.tavoli.get(id).versione, 1);
  assert.equal(tavolo.stato.mani[1].length, 12);
});

test('due siedi sullo stesso posto', async t => {
  const { srv, id, tavolo: primo } = await nuovo(t);
  // il secondo ha il canale muto: non sa ancora della prima mossa
  const client = srv.client();
  const muto = { on: () => muto, subscribe: () => muto, send: async () => 'ok' };
  const secondo = await apriTavolo({ ...client, channel: () => muto }, id, () => {});
  t.after(() => secondo.chiudi());
  await primo.invia(siediti(1, 'Bruno', 't1'));
  await assert.rejects(secondo.invia(siediti(1, 'Carla', 't2')), ErroreConflitto);
  assert.equal(secondo.stato.giocatori[1].nome, 'Bruno');
  await assert.rejects(secondo.invia(siediti(1, 'Carla', 't2')), { name: 'ErroreMossa', message: 'Posto già occupato' });
  assert.equal(srv.tavoli.get(id).stato.giocatori[1].nome, 'Bruno');
});

test('avviso con versione vecchia', async t => {
  const { srv, tavolo, visti } = await nuovo(t);
  await tavolo.invia(siediti(1, 'Bruno', 't1'));
  const [canale] = srv.canali;
  const letture = srv.letture();
  for (const versione of [0, 1]) canale.ricevi({ payload: { versione } });
  await giri();
  assert.equal(srv.letture(), letture);
  canale.ricevi({ payload: { versione: 2 } });
  await giri();
  assert.equal(srv.letture(), letture + 1);
  assert.equal(visti.length, 1);
});

test('suStato che lancia non blocca invia: l\'errore va in console', async t => {
  const srv = server();
  const id = await creaTavolo(srv.client(), attesa());
  const rotto = new Error('disegno rotto');
  const scritti = t.mock.method(console, 'error', () => {});
  const tavolo = await apriTavolo(srv.client(), id, () => { throw rotto; });
  t.after(() => tavolo.chiudi());
  await tavolo.invia(siediti(1, 'Bruno', 't1'));
  assert.equal(tavolo.versione, 1);
  assert.equal(srv.inviati.length, 1);
  assert.deepEqual(scritti.mock.calls.map(c => c.arguments), [[rotto]]);
});

test('avviso senza payload: ignorato', async t => {
  const { srv } = await nuovo(t);
  const [canale] = srv.canali;
  const letture = srv.letture();
  canale.ricevi({ type: 'broadcast', event: 'aggiornato' });
  await giri();
  assert.equal(srv.letture(), letture);
});

test('invia mentre un altro è in corso: Mossa in corso', async t => {
  const { srv, tavolo } = await nuovo(t);
  const primo = tavolo.invia(siediti(1, 'Bruno', 't1'));
  await assert.rejects(tavolo.invia(siediti(2, 'Carla', 't2')), { name: 'ErroreMossa', message: 'Mossa in corso' });
  await primo;
  assert.equal(srv.chiamate.filter(x => x === 'aggiorna_tavolo').length, 1);
  await tavolo.invia(siediti(2, 'Carla', 't2'));
  assert.equal(tavolo.versione, 2);
});

test('una lettura vecchia che arriva tardi non sovrascrive la nuova', async t => {
  const srv = server();
  const client = srv.client();
  const id = await creaTavolo(client, attesa());
  let trattieni = false;
  let rilascia;
  const lento = {
    ...client,
    rpc: (nome, argomenti) => ({
      async abortSignal(segnale) {
        const risposta = await client.rpc(nome, argomenti).abortSignal(segnale);
        if (trattieni && nome === 'leggi_tavolo') {
          trattieni = false;
          await new Promise(ok => { rilascia = ok; });
        }
        return risposta;
      },
    }),
  };
  const visti = [];
  const tavolo = await apriTavolo(lento, id, st => visti.push(st));
  t.after(() => tavolo.chiudi());
  trattieni = true;
  const vecchia = tavolo.rileggi();
  await giri();
  await tavolo.invia(siediti(1, 'Bruno', 't1'));
  rilascia();
  await vecchia;
  assert.equal(tavolo.versione, 1);
  assert.equal(tavolo.stato.giocatori[1].nome, 'Bruno');
  assert.equal(visti.length, 1);
});

test('rilegge su SUBSCRIBED e ogni 5 secondi, fino a chiudi', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { srv, tavolo } = await nuovo(t);
  const [canale] = srv.canali;
  let attese = srv.letture();
  const controlla = async piu => {
    await giri();
    assert.equal(srv.letture(), attese += piu);
  };
  canale.stato('CHANNEL_ERROR');
  await controlla(0);
  canale.stato('SUBSCRIBED');
  await controlla(1);
  t.mock.timers.tick(4999);
  await controlla(0);
  t.mock.timers.tick(1);
  await controlla(1);
  // una rilettura fallita in sottofondo non è un errore
  srv.guasti.leggi_tavolo = 'eccezione';
  t.mock.timers.tick(5000);
  await controlla(1);
  tavolo.chiudi();
  assert.equal(srv.canali.size, 0);
  t.mock.timers.tick(20000);
  await controlla(0);
});

test('nel browser rilegge tornando visibile e online, e non mentre è nascosta', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const pagina = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const finestra = new EventTarget();
  Object.assign(globalThis, {
    document: pagina,
    addEventListener: finestra.addEventListener.bind(finestra),
    removeEventListener: finestra.removeEventListener.bind(finestra),
  });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.addEventListener;
    delete globalThis.removeEventListener;
  });
  const { srv, tavolo } = await nuovo(t);
  let attese = srv.letture();
  const controlla = async piu => {
    await giri();
    assert.equal(srv.letture(), attese += piu);
  };
  const cambia = visibilita => {
    pagina.visibilityState = visibilita;
    pagina.dispatchEvent(new Event('visibilitychange'));
  };
  cambia('hidden');
  t.mock.timers.tick(10000);
  await controlla(0);
  cambia('visible');
  await controlla(1);
  finestra.dispatchEvent(new Event('online'));
  await controlla(1);
  tavolo.chiudi();
  cambia('visible');
  finestra.dispatchEvent(new Event('online'));
  await controlla(0);
});

test('con il supabase-js di vendor/: errori, rete persa e timeout diventano ErroreRete', async t => {
  vm.runInThisContext(readFileSync(new URL('../vendor/supabase.js', import.meta.url), 'utf8'));
  let risposta;
  const client = globalThis.supabase.createClient('http://supabase.invalid', 'chiave-finta', {
    global: { fetch: (url, opzioni) => risposta(opzioni) },
    realtime: { transport: class {} },
  });
  risposta = async () => Response.json(INESISTENTE);
  assert.equal(await creaTavolo(client, attesa()), INESISTENTE);
  risposta = async () => Response.json({ message: 'no' }, { status: 500 });
  await assert.rejects(creaTavolo(client, attesa()), ErroreRete);
  risposta = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(creaTavolo(client, attesa()), ErroreRete);
  // il server non risponde mai: scade il limite, abbreviato a 10 ms per il test
  const durate = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    durate.push(ms);
    const controllo = new AbortController();
    setTimeout(() => controllo.abort(), 10);
    return controllo.signal;
  });
  risposta = ({ signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
  await assert.rejects(creaTavolo(client, attesa()), ErroreRete);
  assert.deepEqual(durate, [10000]);
});

// forme degli errori misurate con vendor/supabase.js: senza risposta SQL il codice è vuoto, assente o numerico
test('errore del server e rete assente hanno messaggi diversi', async () => {
  const fallisce = risposta => ({ rpc: () => ({ abortSignal: async () => risposta() }) });
  const errore = error => () => ({ data: null, error });
  const casi = [
    [errore({ code: '42P01', message: 'relation does not exist' }), 'server'],
    [errore({ code: 'PGRST202', message: 'no function' }), 'server'],
    [errore({ code: '', message: 'TypeError: Failed to fetch' }), 'rete'],
    [errore({ code: '', message: 'TimeoutError: The operation was aborted due to timeout' }), 'rete'],
    [errore({ message: '<h1>bad gateway</h1>' }), 'rete'],
    [() => { throw new DOMException('scaduto', 'TimeoutError'); }, 'rete'],
  ];
  const messaggi = {
    server: 'Il server del gioco ha risposto con un errore, riprova più tardi',
    rete: 'Connessione assente, riprova',
  };
  for (const [risposta, tipo] of casi) {
    await assert.rejects(creaTavolo(fallisce(risposta), {}), e => {
      assert.ok(e instanceof ErroreRete && e.cause);
      assert.equal(e.message, messaggi[tipo]);
      return true;
    });
  }
});

const testi = lista => lista.map(m => m.testo);

test('scrivi riuscito avvisa e rilegge', async t => {
  const { srv, id, tavolo, chat } = await nuovo(t);
  const altro = await apri(t, srv, id);
  await giri();
  assert.deepEqual(chat, [[]]);
  await tavolo.scrivi(0, 'Anna', 'ciao');
  await giri();
  assert.deepEqual(testi(tavolo.messaggi), ['ciao']);
  assert.equal(chat.at(-1), tavolo.messaggi);
  assert.deepEqual(srv.inviati, [{ nome: `tavolo:${id}`, type: 'broadcast', event: 'chat', payload: {} }]);
  assert.deepEqual(testi(altro.chat.at(-1)), ['ciao']);
  // una lettura senza novità non richiama
  const volte = chat.length;
  const [canale] = srv.canali;
  canale.ricevi({ event: 'chat' });
  await giri();
  assert.equal(chat.length, volte);
});

test('scrivi senza rete: ErroreRete, e il nuovo tentativo usa la stessa chiave', async t => {
  const { srv, tavolo } = await nuovo(t);
  srv.guasti.scrivi_messaggio = 'dopo';
  await assert.rejects(tavolo.scrivi(0, 'Anna', 'ciao'), ErroreRete);
  delete srv.guasti.scrivi_messaggio;
  await tavolo.scrivi(0, 'Anna', 'ciao');
  assert.deepEqual(testi(srv.messaggi), ['ciao']);
  // riuscito: lo stesso testo di nuovo è un messaggio nuovo
  await tavolo.scrivi(0, 'Anna', 'ciao');
  assert.deepEqual(testi(srv.messaggi), ['ciao', 'ciao']);
  // un testo diverso fallito in mezzo non fa perdere la chiave del primo
  srv.guasti.scrivi_messaggio = 'dopo';
  await assert.rejects(tavolo.scrivi(0, 'Anna', 'uno'), ErroreRete);
  await assert.rejects(tavolo.scrivi(0, 'Anna', 'due'), ErroreRete);
  delete srv.guasti.scrivi_messaggio;
  await tavolo.scrivi(0, 'Anna', 'uno');
  assert.deepEqual(testi(srv.messaggi), ['ciao', 'ciao', 'uno', 'due']);
});

test('scrivi durante invia riesce, e un errore della chat non tocca la mossa', async t => {
  const { srv, tavolo } = await nuovo(t);
  const mossa = tavolo.invia(siediti(1, 'Bruno', 't1'));
  await tavolo.scrivi(0, 'Anna', 'ciao');
  await mossa;
  assert.equal(tavolo.versione, 1);
  assert.deepEqual(testi(srv.messaggi), ['ciao']);
  srv.guasti.scrivi_messaggio = srv.guasti.leggi_messaggi = 'errore';
  await assert.rejects(tavolo.scrivi(0, 'Anna', 'no'), ErroreRete);
  await tavolo.invia(siediti(2, 'Carla', 't2'));
  assert.equal(tavolo.versione, 2);
});

test('leggi_messaggi in errore: il tavolo si apre, chat non disponibile una volta sola', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const srv = server();
  const id = await creaTavolo(srv.client(), attesa());
  srv.guasti.leggi_messaggi = 'errore';
  const { tavolo, chat } = await apri(t, srv, id);
  await giri();
  assert.deepEqual(chat, [null]);
  t.mock.timers.tick(15000);
  await giri();
  assert.deepEqual(chat, [null]);
  // applicato lo script, la chat compare da sola; un errore successivo tiene i messaggi letti
  delete srv.guasti.leggi_messaggi;
  t.mock.timers.tick(15000);
  await giri();
  assert.deepEqual(chat, [null, []]);
  srv.guasti.leggi_messaggi = 'eccezione';
  t.mock.timers.tick(15000);
  await giri();
  assert.deepEqual(tavolo.messaggi, []);
  assert.equal(chat.length, 2);
});

test('la chat si rilegge su SUBSCRIBED e ogni 15 secondi, fino a chiudi', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { srv, tavolo } = await nuovo(t);
  const [canale] = srv.canali;
  await giri();
  const lette = () => srv.chiamate.filter(x => x === 'leggi_messaggi').length;
  assert.equal(lette(), 1);
  canale.stato('SUBSCRIBED');
  await giri();
  assert.equal(lette(), 2);
  t.mock.timers.tick(15000);
  await giri();
  assert.equal(lette(), 3);
  tavolo.chiudi();
  t.mock.timers.tick(30000);
  await giri();
  assert.equal(lette(), 3);
});

test('una lettura vecchia dei messaggi non sovrascrive la nuova', async t => {
  const srv = server();
  const client = srv.client();
  const id = await creaTavolo(client, attesa());
  let trattieni = false;
  let rilascia;
  const lento = {
    ...client,
    rpc: (nome, argomenti) => ({
      async abortSignal(segnale) {
        const risposta = await client.rpc(nome, argomenti).abortSignal(segnale);
        if (trattieni && nome === 'leggi_messaggi') {
          trattieni = false;
          await new Promise(ok => { rilascia = ok; });
        }
        return risposta;
      },
    }),
  };
  const tavolo = await apriTavolo(lento, id, () => {}, () => {});
  t.after(() => tavolo.chiudi());
  await giri();
  const [canale] = srv.canali;
  trattieni = true;
  canale.ricevi({ event: 'chat' });
  await giri();
  await tavolo.scrivi(0, 'Anna', 'ciao');
  rilascia();
  await giri();
  assert.deepEqual(testi(tavolo.messaggi), ['ciao']);
});

// jsonb restituisce le chiavi in un altro ordine
const riordinato = x => Array.isArray(x) ? x.map(riordinato)
  : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).reverse().map(k => [k, riordinato(x[k])])) : x;

test('risposta persa: fatta solo se la versione dopo ha lo stesso contenuto', async t => {
  const { srv, id, tavolo } = await nuovo(t);
  const riga = () => srv.tavoli.get(id);
  // salvata, e riletta con le chiavi in un altro ordine
  srv.guasti.aggiorna_tavolo = 'dopo';
  const primo = tavolo.invia(siediti(1, 'Bruno', 't1'));
  riga().stato = riordinato(riga().stato);
  await primo;
  assert.equal(tavolo.versione, 1);
  // non salvata, ma un altro ha scritto la versione successiva
  srv.guasti.aggiorna_tavolo = 'errore';
  const secondo = tavolo.invia(siediti(2, 'Carla', 't2'));
  srv.tavoli.set(id, { versione: 2, stato: siedi(riga().stato, 3, 'Dario', 't3') });
  await assert.rejects(secondo, ErroreRete);
  assert.equal(tavolo.versione, 2);
});

test('la chiave per ritentare dura al massimo 60 secondi', async t => {
  let ora = 1000;
  t.mock.method(Date, 'now', () => ora);
  const { srv, tavolo } = await nuovo(t);
  srv.guasti.scrivi_messaggio = 'dopo';
  await assert.rejects(tavolo.scrivi(0, 'Anna', 'ciao'), ErroreRete);
  delete srv.guasti.scrivi_messaggio;
  ora += 60000;
  await tavolo.scrivi(0, 'Anna', 'ciao');
  assert.deepEqual(testi(srv.messaggi), ['ciao', 'ciao']);
});

test('scrivi non aspetta la rilettura', async t => {
  const srv = server();
  const client = srv.client();
  const id = await creaTavolo(client, attesa());
  let trattieni = false;
  const lento = {
    ...client,
    rpc: (nome, argomenti) => trattieni && nome === 'leggi_messaggi'
      ? { abortSignal: () => new Promise(() => {}) } : client.rpc(nome, argomenti),
  };
  const tavolo = await apriTavolo(lento, id, () => {});
  t.after(() => tavolo.chiudi());
  await giri();
  trattieni = true;
  let finito = false;
  tavolo.scrivi(0, 'Anna', 'ciao').then(() => { finito = true; });
  await giri();
  assert.ok(finito);
});
