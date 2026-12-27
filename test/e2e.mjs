import http from 'node:http';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { nuovoTavolo, siedi, avvia } from '../src/partita.js';
import { componi, seme, valore } from '../src/regole.js';
import { ordina } from '../src/ordine.js';

const radice = new URL('..', import.meta.url).pathname;
const tipi = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  let path = new URL(req.url, 'http://x').pathname;
  if (path === '/') path = '/index.html';
  try {
    const corpo = await readFile(join(radice, path));
    res.writeHead(200, { 'content-type': `${tipi[extname(path)]}; charset=utf-8` }).end(corpo);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
// BASE=https://... prova un sito già pubblicato; REALE=1 usa il Supabase vero e solo le prove "vero:"
const base = process.env.BASE?.replace(/\/?$/, '/') ?? `http://127.0.0.1:${server.address().port}/`;
const REALE = Boolean(process.env.REALE);

// le tre RPC, in memoria, con le stesse regole di versione di supabase/
const tavoli = new Map();
let guasto = false, persa = false;
let invii = 0, attesaChat = 0;
let guastoChat = false, chatAssente = false;
const messaggi = [];
function scriviFinto(tavolo, posto, nome, testo, chiave = randomUUID()) {
  if (!messaggi.some(m => m.chiave === chiave)) messaggi.push({ id: messaggi.length + 1, chiave, tavolo, posto, nome, testo });
  return null;
}
let ritardo = 0, salvataggi = 0;
const rpc = {
  crea_tavolo: ({ p_stato }) => {
    const id = randomUUID();
    tavoli.set(id, { versione: 0, stato: p_stato });
    return id;
  },
  leggi_tavolo: ({ p_id }) => tavoli.get(p_id) ?? null,
  aggiorna_tavolo: ({ p_id, p_versione, p_stato }) => {
    const t = tavoli.get(p_id);
    if (!t || t.versione !== p_versione) return null;
    tavoli.set(p_id, { versione: p_versione + 1, stato: p_stato });
    return p_versione + 1;
  },
  scrivi_messaggio: ({ p_chiave, p_tavolo, p_posto, p_nome, p_testo }) => scriviFinto(p_tavolo, p_posto, p_nome, p_testo, p_chiave),
  leggi_messaggi: ({ p_tavolo }) => messaggi.filter(m => m.tavolo === p_tavolo).slice(-50),
};

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const errori = [];

async function contesto(opzioni = {}, chiave = 'chiave-finta') {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, ...opzioni });
  c.setDefaultTimeout(8000);
  c.on('page', p => p.on('pageerror', e => errori.push(e.message)));
  if (REALE) {
    // senza le riletture a tempo di rete.js: le novità possono arrivare solo da Realtime
    await c.addInitScript(() => {
      const vero = window.setInterval;
      window.setInterval = (fn, ms, ...resto) => ms === 5000 || ms === 15000 ? 0 : vero(fn, ms, ...resto);
    });
    return c;
  }
  await c.route(/supabase\.co/, async route => {
    const funzione = route.request().url().match(/\/rpc\/(\w+)/)?.[1];
    if (!funzione) return route.abort();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    // chat.sql non ancora applicato
    if (chatAssente && funzione.includes('messagg')) return route.fulfill({ status: 404, headers, json: { code: 'PGRST202', message: 'no function' } });
    if (guastoChat && funzione === 'scrivi_messaggio') return route.fulfill({ status: 500, headers, json: { message: 'guasto' } });
    if (guasto && funzione === 'aggiorna_tavolo') return route.fulfill({ status: 500, headers, json: { message: 'guasto' } });
    if (funzione === 'aggiorna_tavolo') {
      salvataggi++;
      await new Promise(ok => setTimeout(ok, ritardo));
    }
    if (funzione === 'scrivi_messaggio') {
      invii++;
      await new Promise(ok => setTimeout(ok, attesaChat));
    }
    const json = rpc[funzione](route.request().postDataJSON());
    // il server ha salvato, la risposta si perde
    if (persa && /^(aggiorna|scrivi)_/.test(funzione)) return route.fulfill({ status: 500, headers, json: { message: 'persa' } });
    route.fulfill({ headers, json });
  });
  await c.routeWebSocket(/supabase/, () => {});
  await c.route('**/src/config.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: `export const URL_SUPABASE='https://prova.supabase.co';export const CHIAVE='${chiave}';`,
  }));
  return c;
}

const carte = p => p.locator('.carte [data-carta]');
const mano = p => carte(p).evaluateAll(l => l.map(e => e.dataset.carta));
const rileggi = p => p.evaluate(() => dispatchEvent(new Event('online')));
const attendi = async (condizione, cosa) => {
  for (let i = 0; i < 100; i++) {
    if (await condizione()) return;
    await new Promise(ok => setTimeout(ok, 50));
  }
  assert.fail(`attesa scaduta: ${cosa}`);
};
const conta = (p, n) => attendi(async () => (await carte(p).count()) === n, `${n} carte in mano`);
const testo = (p, t) => p.getByText(t).first().waitFor();
const bottone = (p, nome) => p.getByRole('button', { name: nome });
const pulsanteChat = p => bottone(p, /^Chat/);
const pannello = p => p.getByRole('dialog', { name: 'Chat' });
const campo = p => p.getByRole('textbox', { name: 'Messaggio' });
const inChat = p => p.getByRole('log').locator('li');
const avvisoChat = p => p.locator('.chat-nuovo');
const nonLetti = (p, n) => attendi(async () => (await pulsanteChat(p).getAttribute('aria-label'))
  === (n ? `Chat, ${n} ${n === 1 ? 'messaggio non letto' : 'messaggi non letti'}` : 'Chat'), `${n} non letti`);
const tallone = p => p.locator('[data-k="tallone"]');
const scarti = p => p.locator('[data-k="scarti"]');

// una mossa arrivata da un altro dispositivo
function cambia(id, modifica) {
  const t = tavoli.get(id);
  const stato = structuredClone(t.stato);
  modifica(stato);
  tavoli.set(id, { versione: t.versione + 1, stato });
}

// il testo che una carta disegnata porta davvero nel DOM
const nomeCarta = c => c[0] === 'J' ? 'Jolly'
  : `${{ 1: 'Asso', 11: 'Fante', 12: 'Donna', 13: 'Re' }[valore(c)] ?? valore(c)} di ${{ C: 'cuori', Q: 'quadri', F: 'fiori', P: 'picche' }[seme(c)]}`;

async function dito(p) {
  const cdp = await p.context().newCDPSession(p);
  return (type, punto) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: punto ? [punto] : [] });
}
const centro = async locator => {
  const r = await locator.boundingBox();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
const premute = p => p.locator('.carte [aria-pressed="true"]').count();
const TOCCO = { hasTouch: true, isMobile: true };

// tavolo già in gioco, scritto direttamente in memoria
function tavoloPronto(modifica = () => {}) {
  let stato = nuovoTavolo(2005, 'Giulia', 't0');
  ['Luca', 'Anna', 'Marco'].forEach((n, i) => { stato = siedi(stato, i + 1, n, `t${i + 1}`); });
  stato = avvia(stato, 't0');
  stato.turno = 0;
  modifica(stato);
  const id = randomUUID();
  tavoli.set(id, { versione: 1, stato });
  return id;
}

async function apri(id, posto, opzioni) {
  const c = await contesto(opzioni);
  await c.addInitScript(t => { if (location.protocol.startsWith('http') && !localStorage.getItem('burraco.token')) localStorage.setItem('burraco.token', t); }, `t${posto}`);
  const p = await c.newPage();
  await p.goto(`${base}?t=${id}`);
  return p;
}

// due fotogrammi: il ridisegno al passaggio dei 1100px e il ResizeObserver sono già avvenuti
const assestato = p => p.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
const misure = async (p, width, height) => {
  await p.setViewportSize({ width, height });
  await assestato(p);
};
const foto = async (p, nome) => {
  if (!process.env.SCREENSHOT_DIR) return;
  await mkdir(process.env.SCREENSHOT_DIR, { recursive: true });
  await p.screenshot({ path: join(process.env.SCREENSHOT_DIR, `${nome}.png`) });
};

async function prova(nome, fn) {
  if (nome.startsWith('vero:') !== REALE) return;
  const prima = browser.contexts();
  await fn();
  assert.deepEqual(errori, [], 'errori in pagina');
  for (const c of browser.contexts()) if (!prima.includes(c)) await c.close();
  console.log(`ok - ${nome}`);
}

try {
  await prova('due giocatori: crea, siediti, un turno a testa', async () => {
    const host = await (await contesto()).newPage();
    await host.goto(base);
    await host.getByLabel('Il tuo nome').fill('Giulia');
    await host.getByLabel('Giocatori').selectOption('2');
    await bottone(host, 'Crea tavolo').click();
    await testo(host, '1 di 2 seduti');
    const altro = await (await contesto({ viewport: { width: 360, height: 640 } })).newPage();
    await altro.goto(host.url());
    await altro.getByLabel('Il tuo nome').fill('Massimiliano Bia');
    await altro.locator('[data-k="posto1"]').click();
    await testo(altro, 'Massimiliano Bia (tu)');
    await foto(altro, 'duello-attesa');
    await rileggi(host);
    await bottone(host, 'Inizia').click();
    await conta(host, 11);
    await rileggi(altro);
    await conta(altro, 11);
    for (const [p, poi] of [[altro, host], [host, altro]]) {
      await tallone(p).click();
      await conta(p, 12);
      await carte(p).first().click();
      await scarti(p).click();
      await conta(p, 11);
      await rileggi(poi);
      await testo(poi, /Tocca a te/);
    }
    assert.equal(await host.locator('.gioc').count(), 1);
    await foto(altro, 'duello-360');
    await misure(altro, 390, 844);
    await foto(altro, 'duello-390');
    await misure(host, 1440, 900);
    await foto(host, 'duello-1440');
  });

  await prova('vero: tavolo, un giro, ricarica e chat, con Realtime entro 2 secondi', async () => {
    const nomi = ['Giulia', 'Luca', 'Anna', 'Marco'];
    const pagine = [];
    for (let i = 0; i < 4; i++) pagine.push(await (await contesto()).newPage());
    const [host] = pagine;
    const presto = luogo => luogo.first().waitFor({ timeout: 2000 });
    const aglAltri = (i, t) => Promise.all(pagine.filter((_, j) => j !== i).map(q => presto(q.getByText(t))));

    await host.goto(base);
    await host.getByLabel('Il tuo nome').fill(nomi[0]);
    await bottone(host, 'Crea tavolo').click();
    await host.waitForURL(/\?t=/);
    for (let i = 1; i < 4; i++) {
      const p = pagine[i];
      await p.goto(host.url());
      await p.getByLabel('Il tuo nome').fill(nomi[i]);
      await p.locator(`[data-k="posto${i}"]`).click();
      await testo(p, `${nomi[i]} (tu)`);
      await presto(host.getByText(nomi[i]));
    }
    await bottone(host, 'Inizia').click();
    await conta(host, 11);
    await Promise.all(pagine.map(p => presto(carte(p).nth(10))));

    for (let giro = 0; giro < 4; giro++) {
      let i = -1;
      await attendi(async () => {
        const turni = await Promise.all(pagine.map(p => p.locator('.turno b').textContent()));
        i = turni.findIndex(t => t.startsWith('Tocca a te'));
        return i >= 0;
      }, 'un giocatore di turno');
      const p = pagine[i];
      await tallone(p).click();
      await conta(p, 12);
      await aglAltri(i, `${nomi[i]} pesca dal tallone`);
      if (giro === 0) {
        await p.reload();
        await conta(p, 12);
        assert.equal(await p.locator('.carte .nuova').count(), 1);
      }
      await carte(p).first().click();
      await scarti(p).click();
      await conta(p, 11);
      await aglAltri(i, `${nomi[i]} scarta`);
    }

    await pulsanteChat(host).click();
    await campo(host).fill('prova');
    await campo(host).press('Enter');
    await attendi(async () => (await inChat(host).count()) === 1, 'messaggio inviato');
    await Promise.all(pagine.slice(1).map(q => presto(bottone(q, 'Chat, 1 messaggio non letto'))));
  });

  await prova('chiave mancante: messaggio chiaro', async () => {
    const p = await (await contesto({}, '')).newPage();
    await p.goto(base);
    await testo(p, /non è ancora configurato/);
  });

  await prova('1-4, 6: creazione, ingresso, giro, ricarica, doppio clic, nome con tag', async () => {
    const pagine = [];
    for (let i = 0; i < 4; i++) pagine.push(await (await contesto()).newPage());
    const [host] = pagine;
    const doppioni = [];
    host.on('console', m => { if (m.text().includes('Multiple GoTrueClient')) doppioni.push(m.text()); });
    await host.goto(base);
    assert.equal(await host.getByLabel('Traguardo').inputValue(), '2005');
    await host.getByLabel('Il tuo nome').fill('<b>Io</b>');
    await bottone(host, 'Crea tavolo').click();
    await host.waitForURL(/\?t=/);
    await testo(host, '<b>Io</b>');
    assert.equal(await host.locator('b', { hasText: /^Io$/ }).count(), 0);
    const link = host.url();
    const id = new URL(link).searchParams.get('t');
    for (const [i, nome] of ['Luca', 'Anna', 'Marco'].entries()) {
      const p = pagine[i + 1];
      await p.goto(link);
      await p.getByLabel('Il tuo nome').fill(nome);
      assert.equal(await bottone(p, 'Inizia').count(), 0);
      await p.locator(`[data-k="posto${i + 1}"]`).click();
      await testo(p, `${nome} (tu)`);
    }
    await rileggi(host);
    await testo(host, 'Marco');
    await foto(host, 'attesa-390');
    assert.deepEqual(doppioni, [], 'un solo client Supabase');
    await bottone(host, 'Inizia').click();
    for (const p of pagine) { await rileggi(p); await conta(p, 11); }

    for (const [i, p] of pagine.entries()) {
      const altrui = tavoli.get(id).stato;
      const visibili = [...altrui.scarti, ...altrui.mani[i]].map(nomeCarta);
      const disegnate = await p.locator('.carta').evaluateAll(l => l.map(e => e.getAttribute('aria-label')));
      assert.deepEqual(disegnate.sort(), [...visibili].sort());
      const html = await p.content();
      const nascoste = [...altrui.mani.flat(), ...altrui.tallone, ...altrui.pozzetti.flat()].map(nomeCarta).filter(n => !visibili.includes(n));
      for (const n of nascoste) assert.ok(!html.includes(n), `carta nascosta nel DOM: ${n}`);
    }

    for (let giro = 0; giro < 4; giro++) {
      const turno = tavoli.get(id).stato.turno;
      const p = pagine[turno];
      await rileggi(p);
      await testo(p, /Tocca a te/);
      const versione = tavoli.get(id).versione;
      if (giro === 0) {
        ritardo = 600;
        salvataggi = 0;
        await tallone(p).dblclick();
        // il secondo clic non deve né salvare, né dare avvisi, né sbloccare il tavolo
        assert.equal(await p.locator('main').getAttribute('aria-busy'), 'true');
        assert.equal(await p.locator('.avviso').textContent(), '');
      } else await tallone(p).click();
      await conta(p, 12);
      if (giro === 0) {
        assert.equal(salvataggi, 1);
        ritardo = 0;
      }
      assert.equal(tavoli.get(id).versione, versione + 1, 'una sola pescata');
      assert.equal(await p.locator('.carte .nuova').count(), 1);
      if (giro === 0) {
        await p.reload();
        await conta(p, 12);
      }
      await carte(p).first().click();
      await scarti(p).click();
      await conta(p, 11);
      assert.equal(tavoli.get(id).stato.turno, (turno + 1) % 4);
    }
  });

  await prova('5: rete in errore durante lo scarto', async () => {
    const id = tavoloPronto(s => { s.passo = 'gioca'; });
    const p = await apri(id, 0);
    await conta(p, 11);
    const carta = (await mano(p))[0];
    await carte(p).first().click();
    guasto = true;
    await scarti(p).click();
    await testo(p, 'Connessione assente, riprova');
    assert.ok((await mano(p)).includes(carta));
    assert.equal(await carte(p).first().getAttribute('aria-pressed'), 'true');
    guasto = false;
    await scarti(p).click();
    await conta(p, 10);
  });

  await prova('7: tavolo inesistente o non valido', async () => {
    const p = await (await contesto()).newPage();
    for (const t of [randomUUID(), 'pippo']) {
      await p.goto(`${base}?t=${t}`);
      await testo(p, 'Tavolo non trovato');
      await bottone(p, 'Crea tavolo').waitFor();
    }
  });

  await prova('8: rientro da un altro dispositivo', async () => {
    const id = tavoloPronto();
    const p = await apri(id, 9);
    await testo(p, 'Anna');
    assert.equal(await p.locator('.carta').count(), 0);
    assert.equal(await pulsanteChat(p).count(), 0);
    await foto(p, 'rientro-390');
    await p.locator('[data-k="posto2"]').click();
    await bottone(p, 'Sono io').click();
    await conta(p, 11);
    assert.deepEqual((await mano(p)).sort(), [...tavoli.get(id).stato.mani[2]].sort());
  });

  await prova('9: chiusura, punti, prossima smazzata e fine partita', async () => {
    const chiusura = s => {
      s.passo = 'gioca';
      s.mani[0] = ['P9a'];
      s.pozzettoPreso = [true, false];
      s.giochi = [[componi(['C3a','C4a','C5a','C6a','C7a','C8a','C9a'])], []];
    };
    const p = await apri(tavoloPronto(chiusura), 0);
    await carte(p).first().click();
    await scarti(p).click();
    await testo(p, 'Burrachi');
    await testo(p, 'Totale');
    await foto(p, 'fine-smazzata-390');
    await p.setViewportSize({ width: 360, height: 640 });
    await foto(p, 'fine-smazzata-360');
    await p.setViewportSize({ width: 1440, height: 900 });
    await foto(p, 'fine-smazzata-1440');
    await bottone(p, 'Prossima smazzata').click();
    await conta(p, 11);

    const q = await apri(tavoloPronto(s => { chiusura(s); s.punti = [1900, 0]; }), 0);
    await carte(q).first().click();
    await scarti(q).click();
    await testo(q, 'Vincono Giulia e Anna');
    await foto(q, 'fine-partita-390');
    await bottone(q, 'Nuovo tavolo').click();
    await bottone(q, 'Crea tavolo').waitFor();
  });

  await prova('10: ordine a mano col mouse, col tocco, da tastiera', async () => {
    for (const tocco of [false, true]) {
      const id = tavoloPronto();
      const p = await apri(id, 0, tocco ? { hasTouch: true, isMobile: true } : {});
      await conta(p, 11);
      const prima = await mano(p);
      const centro = async i => {
        const r = await carte(p).nth(i).boundingBox();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      };
      const da = await centro(0), a = await centro(2);
      if (tocco) {
        const cdp = await p.context().newCDPSession(p);
        const manda = (type, punto) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: punto ? [punto] : [] });
        await manda('touchStart', da);
        await p.waitForTimeout(400);
        for (let i = 1; i <= 5; i++) await manda('touchMove', { x: da.x + (a.x - da.x) * i / 5, y: da.y });
        await manda('touchEnd');
      } else {
        await p.mouse.move(da.x, da.y);
        await p.mouse.down();
        await p.mouse.move(a.x, a.y, { steps: 5 });
        await p.mouse.up();
      }
      const attesa = [prima[1], prima[2], prima[0], ...prima.slice(3)];
      await attendi(async () => (await mano(p)).join() === attesa.join(), 'ordine dopo il trascinamento');
      assert.equal(await p.locator('.carte [aria-pressed="true"]').count(), 0);
      await p.reload();
      await conta(p, 11);
      assert.deepEqual(await mano(p), attesa);
      if (tocco) await carte(p).first().tap();
      else await carte(p).first().click();
      assert.equal(await carte(p).first().getAttribute('aria-pressed'), 'true');

      await tallone(p).click();
      await conta(p, 12);
      const dopo = await mano(p);
      assert.deepEqual(dopo.slice(0, 11), attesa);
      assert.equal(await carte(p).last().evaluate(e => e.classList.contains('nuova')), true);

      await carte(p).first().focus();
      await p.keyboard.press('Alt+ArrowRight');
      assert.deepEqual((await mano(p)).slice(0, 2), [dopo[1], dopo[0]]);
      await p.keyboard.press('Alt+ArrowLeft');
      assert.deepEqual(await mano(p), dopo);
      await p.locator('[data-k="ordina"]').click();
      await testo(p, 'Ordina: seme');
    }
  });

  await prova('rientro in attesa: un browser nuovo riprende il posto di chi ha creato il tavolo', async () => {
    let stato = nuovoTavolo(1005, 'Giulia', 't0');
    ['Luca', 'Anna', 'Marco'].forEach((n, i) => { stato = siedi(stato, i + 1, n, `t${i + 1}`); });
    const id = rpc.crea_tavolo({ p_stato: stato });
    const p = await apri(id, 9);
    await p.locator('[data-k="posto0"]').click();
    await foto(p, 'rientro-attesa-390');
    await bottone(p, 'Sono io').click();
    await testo(p, 'Giulia (tu)');
    await bottone(p, 'Inizia').click();
    await conta(p, 11);
    assert.equal(tavoli.get(id).stato.giocatori[0].token, 't9');
  });

  await prova('memoria del browser bloccata: si crea, si gioca e si aggiorna', async () => {
    const c = await contesto();
    await c.addInitScript(() => Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('bloccata', 'SecurityError'); },
    }));
    const p = await c.newPage();
    await p.goto(base);
    await p.getByLabel('Il tuo nome').fill('Giulia');
    await bottone(p, 'Crea tavolo').click();
    await testo(p, 'Giulia (tu)');
    const id = new URL(p.url()).searchParams.get('t');
    cambia(id, s => ['Luca', 'Anna', 'Marco'].forEach((n, i) => { s.giocatori[i + 1] = { nome: n, token: `t${i + 1}` }; }));
    await rileggi(p);
    await bottone(p, 'Inizia').click();
    await conta(p, 11);
    const prima = await mano(p);
    await carte(p).first().focus();
    await p.keyboard.press('Alt+ArrowRight');
    assert.deepEqual((await mano(p)).slice(0, 2), [prima[1], prima[0]]);
    cambia(id, s => { s.ultima = { posto: 1, testo: 'Luca fa qualcosa' }; });
    await rileggi(p);
    await testo(p, /Luca fa qualcosa/);
    assert.deepEqual((await mano(p)).slice(0, 2), [prima[1], prima[0]]);
  });

  await prova('smazzata o tavolo nuovo: si torna all\'ordine per seme', async () => {
    const id = tavoloPronto();
    const p = await apri(id, 0);
    await conta(p, 11);
    await carte(p).first().focus();
    await p.keyboard.press('Alt+ArrowRight');
    await testo(p, 'Ordina: a mano');
    // la fine della smazzata precedente non è mai arrivata a questo telefono
    const nuova = ['P9a', 'C4a', 'F2a', 'Q13a', 'C3a', 'J1', 'P3a'];
    cambia(id, s => { s.storico = [[]]; s.mani[0] = nuova; });
    await rileggi(p);
    await conta(p, 7);
    assert.deepEqual(await mano(p), ordina(nuova, 'seme'));
    await testo(p, 'Ordina: seme');

    await p.evaluate(() => localStorage.setItem('burraco.ordine', 'mano'));
    const altro = tavoloPronto();
    await p.goto(`${base}?t=${altro}`);
    await conta(p, 11);
    assert.deepEqual(await mano(p), ordina(tavoli.get(altro).stato.mani[0], 'seme'));
  });

  await prova('campi a 16px, e un aggiornamento non disturba chi scrive il nome', async () => {
    const id = rpc.crea_tavolo({ p_stato: nuovoTavolo(1005, 'Giulia', 't0') });
    const p = await apri(id, 9);
    const campo = p.getByLabel('Il tuo nome');
    await campo.fill('Marco');
    await campo.evaluate(e => { e.setSelectionRange(2, 2); e.segno = true; });
    assert.equal(await campo.evaluate(e => getComputedStyle(e).fontSize), '16px');
    cambia(id, s => { s.giocatori[1] = { nome: 'Luca', token: 't1' }; });
    await rileggi(p);
    await testo(p, 'Luca');
    assert.deepEqual(await campo.evaluate(e => [e.segno, e.value, e.selectionStart, document.activeElement === e]), [true, 'Marco', 2, true]);
    await p.goto(base);
    assert.equal(await p.getByLabel('Traguardo').evaluate(e => getComputedStyle(e).fontSize), '16px');
  });

  await prova('tocco: aggiornamento durante la pressione, pressione ferma, trascinamento', async () => {
    const id = tavoloPronto();
    const p = await apri(id, 0, TOCCO);
    await conta(p, 11);
    const manda = await dito(p);
    const prima = await mano(p);
    const da = await centro(carte(p).nth(0)), a = await centro(carte(p).nth(2));
    for (const momento of ['pressione', 'trascinamento']) {
      await p.reload();
      await conta(p, 11);
      const iniziale = await mano(p);
      await carte(p).first().evaluate(e => { e.segno = true; });
      await manda('touchStart', da);
      if (momento === 'trascinamento') {
        await p.waitForTimeout(400);
        await manda('touchMove', { x: da.x + 20, y: da.y });
      }
      cambia(id, s => { s.ultima = { posto: 1, testo: `novità in ${momento}` }; });
      await rileggi(p);
      await p.waitForTimeout(400);
      assert.equal(await carte(p).first().evaluate(e => e.segno), true, `ridisegno durante: ${momento}`);
      for (let i = 1; i <= 5; i++) await manda('touchMove', { x: da.x + (a.x - da.x) * i / 5, y: da.y });
      await manda('touchEnd');
      await attendi(async () => (await mano(p)).join() === [iniziale[1], iniziale[2], iniziale[0], ...iniziale.slice(3)].join(), `spostata dopo ${momento}`);
      await testo(p, new RegExp(`novità in ${momento}`));
      assert.equal(await premute(p), 0);
    }
    assert.notDeepEqual(await mano(p), prima);

    const ordine = await mano(p);
    for (const attese of [1, 0]) {
      await manda('touchStart', da);
      await p.waitForTimeout(700);
      await manda('touchEnd');
      await p.waitForTimeout(200);
      assert.equal(await premute(p), attese, 'pressione ferma = tocco');
      assert.deepEqual(await mano(p), ordine);
    }
  });

  await prova('mouse: un rilascio mai arrivato non blocca il ridisegno', async () => {
    const id = tavoloPronto();
    const p = await apri(id, 0);
    await conta(p, 11);
    const da = await centro(carte(p).nth(0));
    await p.mouse.move(da.x, da.y);
    await p.mouse.down();
    // il rilascio si perde: il primo segno è un movimento senza pulsanti premuti
    await carte(p).first().dispatchEvent('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 0, clientX: da.x, clientY: da.y });
    cambia(id, s => { s.ultima = { posto: 1, testo: 'novità dopo il rilascio perso' }; });
    await rileggi(p);
    await testo(p, /novità dopo il rilascio perso/);
  });

  await prova('tocco: lo scorrimento veloce scorre, non riordina e non seleziona', async () => {
    const id = tavoloPronto(s => { s.mani[0] = [...s.mani[0], ...s.tallone.splice(0, 14)]; });
    const p = await apri(id, 0, { ...TOCCO, viewport: { width: 360, height: 640 } });
    await conta(p, 25);
    const manda = await dito(p);
    const prima = await mano(p);
    const da = await centro(carte(p).nth(10));
    await manda('touchStart', da);
    await p.waitForTimeout(100); // il dito si posa un attimo, ben sotto i 300 ms
    for (let i = 1; i <= 6; i++) await manda('touchMove', { x: da.x, y: da.y - 20 * i });
    assert.equal(await p.locator('.carte .trascina').count(), 0, 'lo scorrimento non diventa trascinamento');
    await manda('touchEnd');
    await attendi(async () => (await p.locator('.carte').evaluate(e => e.scrollTop)) > 0, 'la mano scorre');
    await p.waitForTimeout(500);
    assert.deepEqual(await mano(p), prima);
    assert.equal(await premute(p), 0);
  });

  await prova('un aggiornamento non toglie la selezione', async () => {
    const id = tavoloPronto(s => { s.turno = 1; });
    const p = await apri(id, 0);
    await conta(p, 11);
    await carte(p).nth(0).click();
    await carte(p).nth(3).click();
    cambia(id, s => { s.ultima = { posto: 1, testo: 'Luca pesca' }; });
    await rileggi(p);
    await testo(p, /Luca pesca/);
    assert.equal(await premute(p), 2);
  });

  await prova('aggiungi qui', async () => {
    const id = tavoloPronto(s => {
      s.passo = 'gioca';
      s.mani[0] = ['C6a', 'P9a', 'P10a'];
      s.giochi = [[componi(['C3a','C4a','C5a']), componi(['Q13a','F13a','P13a'])], [componi(['C7a','C8a','C9a'])]];
    });
    const p = await apri(id, 0);
    await conta(p, 3);
    assert.equal(await p.getByText('Aggiungi qui').count(), 0);
    await p.locator('[data-carta="C6a"]').click();
    assert.equal(await p.getByText('Aggiungi qui').count(), 1);
    await foto(p, 'aggiungi-qui-390');
    await p.locator('[data-k="gioco1"]').click();
    await testo(p, 'Combinazione non valida');
    assert.equal(await p.locator('[data-carta="C6a"]').getAttribute('aria-pressed'), 'true');
    await p.locator('[data-k="gioco0"]').click();
    await conta(p, 2);
    assert.equal(tavoli.get(id).stato.giochi[0][0].carte.length, 4);
    assert.equal(await p.getByText('Aggiungi qui').count(), 0);
  });

  await prova('suggerimenti: pesca, raccogli, scarta qui', async () => {
    const id = tavoloPronto();
    const p = await apri(id, 0);
    const altro = await apri(id, 1);
    await conta(p, 11);
    await conta(altro, 11);
    const inviti = q => q.locator('.mazzi .qui').allTextContents();
    const posizioni = () => p.locator('.mazzi button, .giochi, .mano').evaluateAll(l => l.map(e => {
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round).join();
    }));
    const aviso = 'Seleziona una sola carta da scartare';
    const tre = async nome => {
      for (const [w, h] of [[360, 640], [390, 844], [1440, 900]]) {
        await misure(p, w, h);
        // l'invito sta sotto la pila: non copre nessun indice
        assert.equal(await p.locator('.mazzo').evaluateAll(l => l.filter(m => m.querySelector('.qui')
          && m.querySelector('.qui').getBoundingClientRect().top < m.querySelector('.pila').getBoundingClientRect().bottom).length), 0);
        await foto(p, `${nome}-${w}`);
        // il contorno (3px) della carta alzata sta dentro l'area che scorre
        assert.ok(await p.locator('.carte').evaluate(z => [...z.querySelectorAll('.sel')]
          .every(c => c.getBoundingClientRect().top - 3 >= z.getBoundingClientRect().top - 0.5)), `selezione tagliata a ${w}`);
      }
      await misure(p, 390, 844);
    };

    assert.deepEqual(await inviti(p), ['Pesca', 'Raccogli']);
    assert.match(await tallone(p).getAttribute('aria-label'), /^Pesca\. /);
    assert.match(await scarti(p).getAttribute('aria-label'), /^Raccogli\. /);
    assert.deepEqual(await inviti(altro), [], 'non è il suo turno');
    await tre('invito-pesca');
    const conInviti = await posizioni();

    ritardo = 600;
    await tallone(p).click();
    assert.deepEqual(await inviti(p), [], 'salvataggio in corso');
    await conta(p, 12);
    ritardo = 0;
    await attendi(async () => (await p.locator('main').getAttribute('aria-busy')) === 'false', 'salvataggio finito');
    assert.deepEqual(await inviti(p), []);
    const senza = await posizioni();
    assert.deepEqual(senza.slice(0, 2), conInviti.slice(0, 2), 'gli inviti non spostano le pile');

    await scarti(p).click();
    await testo(p, aviso);
    await carte(p).nth(0).click();
    assert.deepEqual(await inviti(p), ['Scarta qui']);
    assert.match(await scarti(p).getAttribute('aria-label'), /^Scarta qui\. /);
    assert.deepEqual(await posizioni(), senza);
    await tre('invito-scarta');
    await carte(p).nth(1).click();
    assert.deepEqual(await inviti(p), []);
    await scarti(p).click();
    await testo(p, aviso);
    assert.equal(await premute(p), 2);
    await carte(p).nth(1).click();
    await scarti(p).click();
    await conta(p, 11);
    assert.deepEqual(await inviti(p), [], 'il turno è passato');
  });

  await prova('modo di prova: due schede, due posti', async () => {
    const c = await contesto();
    const [a, b] = [await c.newPage(), await c.newPage()];
    let stato = nuovoTavolo(1005, 'Host', 'host');
    const id = rpc.crea_tavolo({ p_stato: stato });
    for (const [p, g, posto] of [[a, 2, 1], [b, 3, 2]]) {
      await p.goto(`${base}?t=${id}&g=${g}`);
      await p.getByLabel('Il tuo nome').fill(`G${g}`);
      await p.locator(`[data-k="posto${posto}"]`).click();
      await testo(p, `G${g} (tu)`);
    }
    stato = tavoli.get(id).stato;
    assert.deepEqual(stato.giocatori.map(x => x?.nome), ['Host', 'G2', 'G3', undefined]);
    assert.notEqual(stato.giocatori[1].token, stato.giocatori[2].token);
    assert.deepEqual(await a.evaluate(() => Object.keys(localStorage).filter(k => k.endsWith('token')).sort()), ['g2.burraco.token', 'g3.burraco.token']);
    assert.ok(!(await a.locator('.link').textContent()).includes('g='));
    await a.goto(`${base}?t=${id}&g=7`);
    await a.getByLabel('Il tuo nome').waitFor();
    assert.ok(await a.evaluate(() => localStorage.getItem('burraco.token')));
  });

  await prova('chat: messaggi agli altri, non letti, frase rapida, testo semplice', async () => {
    const id = tavoloPronto();
    const pagine = [];
    for (let i = 0; i < 4; i++) pagine.push(await apri(id, i));
    for (const p of pagine) await conta(p, 11);
    const [a, b, c] = pagine;
    await a.waitForTimeout(300); // la prima lettura è lo storico: niente avviso
    await pulsanteChat(a).click();
    assert.ok(await campo(a).evaluate(e => document.activeElement === e));
    await campo(a).fill('<b>x</b>');
    await campo(a).press('Enter');
    await attendi(async () => (await inChat(a).count()) === 1 && (await campo(a).inputValue()) === '', 'inviato');
    assert.equal(await a.getByRole('log').locator('span').textContent(), '<b>x</b>');
    assert.equal(await a.getByRole('log').locator('b', { hasText: /^x$/ }).count(), 0);
    assert.equal(await inChat(a).getAttribute('class'), 'mio');
    assert.equal(await avvisoChat(a).textContent(), '');

    for (const p of pagine.slice(1)) {
      await rileggi(p);
      await nonLetti(p, 1);
      assert.equal(await avvisoChat(p).textContent(), 'Giulia: <b>x</b>');
      assert.ok((await avvisoChat(p).boundingBox()).y + (await avvisoChat(p).boundingBox()).height
        < (await p.locator('.mano').boundingBox()).y, 'l\'avviso non copre la mano');
    }
    await attendi(async () => (await avvisoChat(b).textContent()) === '', 'avviso sparito');

    await pulsanteChat(b).click();
    await nonLetti(b, 0);
    assert.equal(await inChat(b).locator('b').textContent(), 'Giulia');
    assert.equal(await inChat(b).getAttribute('class'), '');
    await bottone(b, 'Bravo!').click();
    await attendi(async () => (await inChat(b).count()) === 2, 'frase rapida');
    assert.equal(messaggi.at(-1).testo, 'Bravo!');
    assert.equal(messaggi.at(-1).nome, 'Luca');
    await b.keyboard.press('Escape');
    assert.equal(await pannello(b).count(), 0);
    assert.ok(await pulsanteChat(b).evaluate(e => document.activeElement === e));

    await rileggi(c);
    await nonLetti(c, 2);
    await c.reload();
    await nonLetti(c, 2);
    assert.equal(await avvisoChat(c).textContent(), '', 'lo storico non è un avviso');
    await pulsanteChat(c).click();
    await nonLetti(c, 0);
    await bottone(c, 'Chiudi la chat').click();
    assert.equal(await pannello(c).count(), 0);
    await c.reload();
    await conta(c, 11);
    await c.waitForTimeout(300);
    await nonLetti(c, 0);
  });

  await prova('chat: invio fallito, mossa altrui mentre si scrive, scorrimento', async () => {
    const id = tavoloPronto(s => { s.turno = 1; });
    const p = await apri(id, 0);
    await conta(p, 11);
    await pulsanteChat(p).click();
    guastoChat = true;
    await campo(p).fill('non parte');
    await campo(p).press('Enter');
    await testo(p, /Messaggio non inviato/);
    assert.equal(await campo(p).inputValue(), 'non parte');
    await campo(p).fill('');
    await bottone(p, 'Un attimo').click();
    await attendi(async () => (await campo(p).inputValue()) === 'Un attimo', 'la frase rapida fallita resta nel campo');
    guastoChat = false;
    await bottone(p, 'Invia').click();
    await attendi(async () => (await inChat(p).count()) === 1, 'inviato al secondo tentativo');
    assert.equal(await campo(p).inputValue(), '');
    assert.ok(await campo(p).evaluate(e => document.activeElement === e), 'il pulsante Invia non ruba il fuoco');
    assert.equal(await p.getByText(/Messaggio non inviato/).count(), 0);

    await campo(p).fill('bozza');
    await campo(p).evaluate(e => e.setSelectionRange(2, 2));
    cambia(id, s => { s.ultima = { posto: 1, testo: 'Luca pesca' }; });
    await rileggi(p);
    await testo(p, /Luca pesca/);
    assert.deepEqual(await campo(p).evaluate(e => [e.value, e.selectionStart, document.activeElement === e]), ['bozza', 2, true]);

    const lista = p.getByRole('log');
    const fondo = () => lista.evaluate(e => e.scrollHeight - e.scrollTop - e.clientHeight);
    for (let i = 0; i < 30; i++) scriviFinto(id, 1, 'Luca', `messaggio ${i}`);
    await rileggi(p);
    await attendi(async () => (await inChat(p).count()) === 31, 'arrivati');
    assert.ok(await fondo() < 2, 'chi era in fondo segue i nuovi');
    await lista.evaluate(e => { e.scrollTop = 0; });
    scriviFinto(id, 1, 'Luca', 'ultimo');
    await rileggi(p);
    await attendi(async () => (await inChat(p).count()) === 32, 'arrivato');
    assert.equal(await lista.evaluate(e => e.scrollTop), 0, 'chi rilegge non viene spostato');
    await bottone(p, 'Chiudi la chat').click();
    await pulsanteChat(p).click();
    assert.ok(await fondo() < 2, 'si riapre in fondo');
  });

  await prova('chat: misure, attesa e fine smazzata', async () => {
    const id = tavoloPronto(s => { s.mani[0] = [...s.mani[0], ...s.tallone.splice(0, 8)]; });
    const nome = 'Massimiliano Rex';
    scriviFinto(id, 1, 'Luca', 'Ciao a tutti');
    scriviFinto(id, 0, 'Giulia', 'Tocca a te');
    scriviFinto(id, 2, nome, 'x'.repeat(200));
    for (const [w, h] of [[360, 640], [390, 844], [820, 600], [1100, 700], [1440, 900]]) {
      const p = await apri(id, 0, { viewport: { width: w, height: h }, ...(w < 800 ? TOCCO : {}) });
      await conta(p, 19);
      await pulsanteChat(p).waitFor();
      await p.waitForTimeout(300);
      const coperto = () => p.evaluate(() => {
        const a = document.querySelector('.chat-apri').getBoundingClientRect();
        return [...document.querySelectorAll('.punti > *, .gioc')].filter(e => {
          const b = e.lastElementChild ?? e;
          const r = b.getBoundingClientRect();
          return r.width && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top;
        }).map(e => e.className + ' ' + JSON.stringify((e.lastElementChild ?? e).getBoundingClientRect()) + JSON.stringify(a));
      });
      assert.deepEqual(await coperto(), [], `il pulsante copre il tavolo a ${w}`);
      scriviFinto(id, 3, 'Marco', `Che sfortuna! Questa volta il pozzetto è andato a loro (${w})`);
      await rileggi(p);
      await attendi(async () => (await avvisoChat(p).textContent()) !== '', 'avviso');
      assert.ok((await avvisoChat(p).boundingBox()).y + (await avvisoChat(p).boundingBox()).height < (await p.locator('.mano').boundingBox()).y);
      await foto(p, `chat-avviso-${w}`);
      await pulsanteChat(p).click();
      assert.equal(await avvisoChat(p).textContent(), '');
      await foto(p, `chat-${w}`);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth
        && [...document.querySelectorAll('.chat, .chat *')].every(e => e.getBoundingClientRect().right <= innerWidth + 0.5)), `scorrimento orizzontale a ${w}`);
      const r = await campo(p).boundingBox();
      assert.ok(r.y + r.height <= h && r.height >= 40, `campo visibile a ${w}`);
      assert.equal(await campo(p).evaluate(e => getComputedStyle(e).fontSize), '16px');
      if (w >= 1100) assert.ok((await p.locator('.tavolo').boundingBox()).x + (await p.locator('.tavolo').boundingBox()).width
        <= (await pannello(p).boundingBox()).x + 0.5, 'su PC il pannello sta a lato');
      // le pile non finiscono sopra gli avversari
      assert.equal(await p.evaluate(() => {
        const r = s => [...document.querySelectorAll(s)].map(e => e.getBoundingClientRect());
        return r('.gioc').filter(g => r('.mazzo').some(m => g.left < m.right && g.right > m.left && g.top < m.bottom && g.bottom > m.top)).length;
      }), 0, `pile sugli avversari a ${w}`);
      if (w >= 1100) assert.equal(await p.evaluate(() => [...document.querySelectorAll('.azioni button, .mazzo button, .carte')]
        .filter(e => { const r = e.getBoundingClientRect(); return r.bottom > innerHeight + 0.5 || r.right > innerWidth - 320 + 0.5; }).length), 0, `tavolo tagliato a ${w}`);
      await bottone(p, 'Chiudi la chat').click();
      assert.equal(await pannello(p).count(), 0);
      await pulsanteChat(p).click();
      await p.keyboard.press('Escape');
      assert.equal(await pannello(p).count(), 0);
    }
    const attesa = rpc.crea_tavolo({ p_stato: nuovoTavolo(1005, 'Giulia', 't0') });
    const q = await apri(attesa, 0);
    await testo(q, 'Giulia (tu)');
    await pulsanteChat(q).click();
    await testo(q, 'Nessun messaggio');
    await foto(q, 'chat-vuota-390');
    cambia(id, s => { s.fase = 'fineSmazzata'; s.storico = [[0, 1].map(() => ({ burrachi: 0, carte: 0, chiusura: 0, pozzetto: 0, mano: 0, totale: 0 }))]; });
    const f = await apri(id, 0, { viewport: { width: 360, height: 640 } });
    await testo(f, 'Fine smazzata');
    await pulsanteChat(f).waitFor();
    await foto(f, 'chat-fine-360');
  });

  await prova('chat non disponibile: il gioco funziona, senza avvisi ripetuti', async () => {
    chatAssente = true;
    const p = await apri(tavoloPronto(), 0);
    await conta(p, 11);
    await pulsanteChat(p).click();
    await testo(p, 'Chat non disponibile');
    assert.equal(await campo(p).count(), 0);
    await foto(p, 'chat-assente-390');
    await rileggi(p);
    assert.equal(await p.locator('.avviso').textContent(), '');
    assert.equal(await avvisoChat(p).textContent(), '');
    await bottone(p, 'Chiudi la chat').click();
    await tallone(p).click();
    await conta(p, 12);
    chatAssente = false;
    await rileggi(p);
    await pulsanteChat(p).click();
    await campo(p).waitFor();
  });

  await prova('chat: telefono di traverso con la tastiera aperta', async () => {
    for (const [w, h, alto] of [[844, 390, 190], [667, 375, 180]]) {
      const id = tavoloPronto();
      scriviFinto(id, 1, 'Luca', 'Ciao a tutti');
      const p = await apri(id, 0, { viewport: { width: w, height: h }, ...TOCCO });
      await conta(p, 11);
      await pulsanteChat(p).click();
      await inChat(p).first().waitFor();
      await p.evaluate(a => {
        document.querySelector('.chat').style.setProperty('--alto', `${a}px`);
        const l = document.querySelector('.chat ul');
        l.scrollTop = l.scrollHeight;
      }, alto);
      await foto(p, `chat-tastiera-${w}`);
      for (const e of [campo(p), bottone(p, 'Invia'), inChat(p).last()]) {
        const r = await e.boundingBox();
        assert.ok(r && r.y >= 0 && r.y + r.height <= alto, `fuori dall'area a ${w}: ${JSON.stringify(r)}`);
      }
      assert.ok(await p.getByRole('log').evaluate(l => l.clientHeight >= l.lastElementChild.offsetHeight), `messaggio leggibile a ${w}`);
    }
  });

  await prova('chat: risposta persa, l\'avviso sparisce quando il messaggio compare', async () => {
    const p = await apri(tavoloPronto(), 0);
    await conta(p, 11);
    await pulsanteChat(p).click();
    persa = true;
    await campo(p).fill('forse parte');
    await campo(p).press('Enter');
    await testo(p, /Messaggio non inviato/);
    persa = false;
    await rileggi(p);
    await attendi(async () => (await inChat(p).count()) === 1, 'compare');
    assert.equal(await p.getByText(/Messaggio non inviato/).count(), 0);
  });

  await prova('chat: durante l\'invio frasi e Invia sono spenti, il campo tiene il fuoco', async () => {
    const p = await apri(tavoloPronto(), 0);
    await conta(p, 11);
    await pulsanteChat(p).click();
    attesaChat = 600;
    invii = 0;
    await campo(p).fill('uno');
    await campo(p).press('Enter');
    for (const nome of ['Bravo!', 'Un attimo', 'Invia']) assert.ok(await bottone(p, nome).isDisabled(), `${nome} spento`);
    await bottone(p, 'Bravo!').click({ force: true });
    assert.ok(await campo(p).evaluate(e => document.activeElement === e));
    await attendi(async () => (await inChat(p).count()) === 1, 'inviato');
    assert.equal(invii, 1);
    for (const nome of ['Bravo!', 'Invia']) assert.ok(await bottone(p, nome).isEnabled(), `${nome} acceso`);
    attesaChat = 0;
  });

  await prova('chat: a scheda nascosta i messaggi restano da leggere', async () => {
    const id = tavoloPronto();
    const p = await apri(id, 0);
    await conta(p, 11);
    await pulsanteChat(p).click();
    const visibilita = v => p.evaluate(v => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
      document.dispatchEvent(new Event('visibilitychange'));
    }, v);
    await visibilita('hidden');
    scriviFinto(id, 1, 'Luca', 'ci sei?');
    await rileggi(p);
    await attendi(async () => (await inChat(p).count()) === 1, 'arrivato');
    await nonLetti(p, 1);
    await visibilita('visible');
    await nonLetti(p, 0);
  });

  await prova('chat: modale quando copre il tavolo, turno nel pannello, ordine di tabulazione', async () => {
    const id = tavoloPronto(s => { s.turno = 1; });
    for (const [w, h, modale] of [[390, 844, true], [820, 600, true], [1440, 900, false]]) {
      const p = await apri(id, 0, { viewport: { width: w, height: h } });
      await conta(p, 11);
      await pulsanteChat(p).waitFor();
      await p.keyboard.press('Tab');
      assert.ok(await pulsanteChat(p).evaluate(e => document.activeElement === e), 'Chat viene per primo');
      await pulsanteChat(p).click();
      assert.equal(await p.locator('main').evaluate(e => Boolean(e.closest('[inert]'))), modale, `inert a ${w}`);
      assert.equal(await pannello(p).getAttribute('aria-modal'), String(modale));
      const turno = pannello(p).getByRole('status').filter({ hasText: 'Tocca a te' });
      assert.equal(await turno.count(), 0);
      cambia(id, s => { s.turno = 0; });
      await rileggi(p);
      await testo(p, /Tocca a te, /);
      assert.equal(await turno.count(), modale ? 1 : 0, `turno nel pannello a ${w}`);
      await foto(p, `chat-turno-${w}`);
      await bottone(p, 'Chiudi la chat').click();
      assert.equal(await p.locator('main').evaluate(e => Boolean(e.closest('[inert]'))), false);
      cambia(id, s => { s.turno = 1; });
    }
    // ridimensionando a pannello aperto
    const p = await apri(id, 0);
    await conta(p, 11);
    await pulsanteChat(p).click();
    await p.setViewportSize({ width: 1440, height: 900 });
    await attendi(async () => !(await p.locator('main').evaluate(e => Boolean(e.closest('[inert]')))), 'di lato non è modale');
    chatAssente = true;
    const q = await apri(tavoloPronto(), 0);
    await conta(q, 11);
    await pulsanteChat(q).click();
    assert.equal(await pannello(q).getByRole('status').filter({ hasText: 'Chat non disponibile' }).count(), 1);
    chatAssente = false;
  });

  await prova('risposta persa ma mossa salvata: nessun errore, selezione tolta', async () => {
    const id = tavoloPronto(s => { s.passo = 'gioca'; });
    const p = await apri(id, 0);
    await conta(p, 11);
    await carte(p).first().click();
    persa = true;
    await scarti(p).click();
    await conta(p, 10);
    await attendi(async () => (await p.locator('main').getAttribute('aria-busy')) === 'false', 'finita');
    persa = false;
    assert.equal(await p.locator('.avviso').textContent(), '');
    assert.equal(await premute(p), 0);
  });

  await prova('punti dell\'ultima smazzata dall\'intestazione', async () => {
    const primo = await apri(tavoloPronto(), 0);
    await conta(primo, 11);
    assert.equal(await primo.locator('.punti button').count(), 0);
    const voce = n => ({ burrachi: 200, carte: n, chiusura: 100, pozzetto: 0, mano: -5, totale: n + 295 });
    const id = tavoloPronto(s => { s.storico = [[voce(111), voce(222)]]; s.punti = [406, 517]; });
    for (const [w, h] of [[360, 640], [390, 844], [1440, 900]]) {
      const p = await apri(id, 0, { viewport: { width: w, height: h } });
      await conta(p, 11);
      const b = bottone(p, /^Punti/);
      assert.equal(await b.getAttribute('aria-expanded'), 'false');
      assert.equal(await p.locator('table').count(), 0);
      await foto(p, `intestazione-${w}`);
      await b.click();
      assert.equal(await b.getAttribute('aria-expanded'), 'true');
      await testo(p, 'Totale smazzata');
      await testo(p, '+111');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await foto(p, `punti-${w}`);
      await b.click();
      assert.equal(await p.locator('table').count(), 0);
    }
  });

  await prova('le carte appena pescate restano evidenziate dopo la ricarica, fino allo scarto', async () => {
    const id = tavoloPronto();
    const p = await apri(id, 0);
    await conta(p, 11);
    await tallone(p).click();
    await conta(p, 12);
    const nuove = () => p.locator('.carte .nuova').evaluateAll(l => l.map(e => e.dataset.carta));
    const pescata = await nuove();
    assert.equal(pescata.length, 1);
    await p.reload();
    await conta(p, 12);
    assert.deepEqual(await nuove(), pescata);
    await carte(p).first().click();
    await scarti(p).click();
    await conta(p, 11);
    await p.reload();
    await conta(p, 11);
    assert.deepEqual(await nuove(), []);
  });

  await prova('PC: mano sovrapposta, il trascinamento prende la carta che si vede', async () => {
    for (const tocco of [false, true]) {
      const id = tavoloPronto(s => { s.mani[0] = [...s.mani[0], ...s.tallone.splice(0, 14)]; });
      const p = await apri(id, 0, { viewport: { width: 1366, height: 650 }, ...(tocco ? { hasTouch: true } : {}) });
      await conta(p, 25);
      const manda = tocco && await dito(p);
      const riquadro = i => carte(p).nth(i).boundingBox();
      assert.ok((await riquadro(1)).x < (await riquadro(0)).x + (await riquadro(0)).width, 'la mano è sovrapposta');
      // si prende la carta da nella sua striscia e la si lascia nel punto (x, y)
      const porta = async (da, x, y) => {
        const r = await riquadro(da);
        const inizio = { x: r.x + 15, y: r.y + 30 };
        if (tocco) {
          await manda('touchStart', inizio);
          await p.waitForTimeout(400);
          for (let i = 1; i <= 5; i++) await manda('touchMove', { x: inizio.x + (x - inizio.x) * i / 5, y });
          await manda('touchEnd');
        } else {
          await p.mouse.move(inizio.x, inizio.y);
          await p.mouse.down();
          await p.mouse.move(x, y, { steps: 5 });
          await p.mouse.up();
        }
        await p.waitForTimeout(200);
      };
      const sposta = (lista, da, a) => {
        const l = [...lista];
        l.splice(a, 0, ...l.splice(da, 1));
        return l;
      };
      const y = (await riquadro(0)).y + 30;
      let prima = await mano(p);
      // in fondo alla striscia visibile della terza: il centro della quarta è più vicino
      await porta(0, (await riquadro(3)).x - 3, y);
      assert.deepEqual(await mano(p), sposta(prima, 0, 2), 'striscia visibile');
      // l'ultima è scoperta per intero: anche il suo bordo sinistro è suo
      prima = await mano(p);
      await porta(5, (await riquadro(24)).x + 3, y);
      assert.deepEqual(await mano(p), sposta(prima, 5, 24), 'ultima carta');
      // riportata al suo posto: non si muove
      prima = await mano(p);
      const r = await riquadro(10);
      await porta(10, r.x + 25, r.y + 30);
      assert.deepEqual(await mano(p), prima, 'rilascio sul posto');
    }
  });

  await prova('PC: scarti, fuoco, 600px di altezza, nome lungo', async () => {
    const id = tavoloPronto(s => {
      s.mani[0] = [...s.mani[0], ...s.tallone.splice(0, 14)];
      s.scarti.push(...s.tallone.splice(0, 23));
      s.ultima = { posto: 1, testo: 'Massimilianorexx raccoglie gli scarti' };
    });
    const p = await apri(id, 0, { viewport: { width: 1366, height: 650 } });
    await conta(p, 25);
    // passando sotto i 1100px (e tornando) gli scarti restano sull'ultima carta
    const inFondo = () => p.locator('[data-s="scarti"]').evaluate(e => e.scrollLeft + e.clientWidth >= e.scrollWidth - 1
      && (innerWidth < 1100 || e.scrollTop + e.clientHeight >= e.scrollHeight - 1));
    for (const [w, h] of [[390, 844], [1366, 650], [820, 600]]) {
      await misure(p, w, h);
      assert.ok(await inFondo(), `scarti dall'ultima carta a ${w}`);
    }

    // da tastiera: contorno diverso dalla selezione, e dentro l'area anche se la carta è alzata
    await misure(p, 1366, 650);
    await carte(p).nth(0).focus();
    for (const scelta of [false, true]) {
      if (scelta) await p.keyboard.press('Space');
      await p.keyboard.press('Shift+Tab');
      await p.keyboard.press('Tab');
      const f = await carte(p).nth(0).evaluate(c => {
        const s = getComputedStyle(c);
        return { stile: s.outlineStyle, sopra: c.getBoundingClientRect().top - parseFloat(s.outlineWidth)
          - parseFloat(s.outlineOffset) - c.parentElement.getBoundingClientRect().top };
      });
      assert.equal(f.stile, 'dashed');
      assert.ok(f.sopra >= -0.5, `fuoco tagliato di ${-f.sopra}px, selezionata: ${scelta}`);
    }

    for (const [w, h, chat] of [[1100, 600], [1280, 600], [1366, 600, true], [1100, 600, true]]) {
      await misure(p, w, h);
      if (chat && !await pannello(p).count()) {
        await pulsanteChat(p).click();
        await assestato(p);
      }
      assert.deepEqual(await p.evaluate(() => {
        const z = document.querySelector('.carte'), u = document.querySelector('.ultima');
        return [z.scrollHeight - z.clientHeight, u.scrollWidth - u.clientWidth];
      }), [0, 0], `mano tagliata o nome fuori colonna a ${w}x${h} ${chat ? 'con la chat' : ''}`);
    }
  });

  await prova('11: misure, carte grandi abbastanza, indici mai coperti', async () => {
    const mazzo = [];
    for (const m of 'ab') for (const s of 'CQFP') for (let v = 1; v <= 13; v++) mazzo.push(s + v + m);
    const gruppo = v => ({ tipo: 'gruppo', carte: [`C${v}a`, `Q${v}a`, `F${v}a`], matta: null });
    const scena = tanti => s => {
      s.passo = 'gioca';
      s.punti = [420, 310];
      s.scarti = ['Q7b', 'F5b', 'P11b', 'Q3b', 'C8b', 'F10b', ...(tanti ? mazzo.slice(52, 70) : [])];
      s.ultima = { posto: 3, testo: 'Marco raccoglie gli scarti' };
      const pulito = componi(['C3a','C4a','C5a','C6a','C7a','C8a','C9a','C10a','C11a']);
      const sporco = componi(['F3a','F4a','F5a','J1','F7a','F8a','F9a','F10a']);
      const lungo = componi(['P1a','P2a','P3a','P4a','P5a','P6a','P7a','P8a','P9a','P10a','P11a','P12a','P13a']);
      s.giochi = tanti
        ? [[pulito, lungo, ...[3,4,5,6,7,8].map(gruppo)], [sporco, ...[1,2,3,4,5,6,7].map(v => gruppo(v + 6))]]
        : [[pulito, componi(['P8b','P9b','P10b','P11b']), gruppo(13)], [sporco, gruppo(12)]];
      if (tanti) s.mani[0] = mazzo.slice(70, 95);
    };
    for (const [w, h, chat] of [[360, 640], [390, 844], [1100, 700], [1366, 650], [1440, 900], [1536, 730], [1920, 950],
      [1100, 700, true], [1366, 650, true], [1440, 900, true]]) {
      for (const tanti of [false, true]) {
        const p = await apri(tavoloPronto(scena(tanti)), 0, { viewport: { width: w, height: h } });
        await conta(p, tanti ? 25 : 11);
        if (chat) {
          await pulsanteChat(p).click();
          await campo(p).waitFor();
          await assestato(p);
        }
        if (!tanti) {
          await carte(p).nth(0).click();
          await carte(p).nth(1).click();
        }
        const caso = `${w}x${h}${chat ? ' con la chat' : ''} ${tanti ? 'piena' : 'sparsa'}`;
        await foto(p, `${tanti ? 'piena' : 'tavolo'}${chat ? '-chat' : ''}-${w}`);
        const misure = await p.evaluate(() => {
          const visibile = (a, b) => {
            const r = document.createRange();
            r.selectNodeContents(a);
            const i = r.getBoundingClientRect(), c = b.getBoundingClientRect();
            return i.right <= c.left + 0.5 || i.bottom <= c.top + 0.5; // accanto, o nella fila sopra
          };
          return {
            largo: document.documentElement.scrollWidth - innerWidth,
            alto: document.documentElement.scrollHeight - innerHeight,
            piccole: [...document.querySelectorAll('.carte [data-carta]')].filter(e => e.offsetWidth < 40 || e.offsetHeight < 56).length,
            mano: document.querySelector('.mano').offsetHeight / innerHeight,
            coperti: [...document.querySelectorAll('.fila .carta + .carta')].filter(b => !visibile(b.previousElementSibling.querySelector('.ang span'), b)).length,
            bottoni: [...document.querySelectorAll('.azioni button, .mazzo button')].filter(e => {
              const r = e.getBoundingClientRect();
              return r.height < 40 || r.width < 40 || r.bottom > innerHeight || r.right > innerWidth;
            }).length,
          };
        });
        assert.deepEqual({ ...misure, mano: misure.mano <= 0.4 }, { largo: 0, alto: 0, piccole: 0, mano: true, coperti: 0, bottoni: 0 }, caso);
        if (w < 1100) continue;
        assert.deepEqual(await p.evaluate(() => {
          const carte = [...document.querySelectorAll('.carte [data-carta]')];
          const zona = document.querySelector('.carte');
          const scarti = document.querySelector('[data-s="scarti"]');
          return {
            strette: carte.filter(e => e.offsetWidth < 84).length,
            // ai quattro angoli di valore e seme c'è la carta stessa, non quella dopo
            coperte: carte.filter(e => [...e.querySelectorAll('.ang span')].filter(s => s.textContent).some(s => {
              const r = document.createRange();
              r.selectNodeContents(s);
              const { left, right, top, bottom } = r.getBoundingClientRect();
              return [[left + 1, top + 3], [right - 1, top + 3], [left + 1, bottom - 3], [right - 1, bottom - 3]]
                .some(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-carta]') !== e);
            })).length,
            scorre: zona.scrollHeight - zona.clientHeight,
            // gli scarti si leggono tutti
            nascosti: scarti.scrollHeight - scarti.clientHeight > 1 || scarti.scrollWidth > scarti.clientWidth,
          };
        }), { strette: 0, coperte: 0, scorre: 0, nascosti: false }, caso);
      }
    }
  });
} finally {
  await browser.close();
  server.close();
}
