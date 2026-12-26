# Burraco online: progetto

Stato: approvato il 2026-12-26.

## Scopo

Giocare a burraco all'italiana online con gli amici: 4 persone, a coppie, ognuno dal proprio smartphone o PC.

**Obiettivi**
- Si entra da un link, senza registrazione.
- Si gioca bene sia da smartphone in verticale sia da PC.
- Una partita interrotta riprende da dove era.

**Fuori dal progetto:** bot, partite in 2 o 3, semipulito, messaggi privati, classifiche, account, difese contro chi manomette il codice.

**Sarebbe un fallimento se:** il tavolo si blocca perché un telefono va in standby, oppure le carte sono troppo piccole da toccare.

## Vincoli

- Solo piani gratuiti. Il progetto Supabase è `rkcubmdbxbowfsldqvys`.
- Supabase free non serve pagine HTML: la pagina sta su GitHub Pages, che con un account gratuito richiede un repository pubblico.
- Supabase free va in pausa dopo circa 7 giorni di inattività.
- Il proprietario non conosce Supabase: i passaggi manuali vanno ridotti al minimo e guidati.

## Strade considerate

1. **Funzione arbitro sul server.** Nasconde davvero le mani, ma aggiunge un pezzo da pubblicare. Scartata: tra i giocatori c'è fiducia.
2. **Regole in SQL.** Scomode da scrivere e testare. Scartata.
3. **Dispositivo dell'host come arbitro.** Preferita dal proprietario se sufficiente. Limite: con lo schermo dell'host spento il browser si sospende e il tavolo si ferma per tutti.
4. **Ogni dispositivo arbitra il proprio turno (scelta).** Stessa fiducia e nessun server da scrivere, come la 3, ma senza dipendere dall'host.

In 3 e 4 le carte di tutti arrivano a tutti i dispositivi. L'app non le mostra, ma un esperto potrebbe leggerle.

## Regole

**Decise dal proprietario**
- Sempre 4 giocatori, mai bot.
- L'host sceglie il traguardo creando il tavolo: 505, 1005, 1505 o 2005.
- Niente semipulito: un burraco con una matta (jolly, o pinella usata come matta) è sporco.
- Al massimo una matta per combinazione, fra jolly e pinelle.
- Un 2 al suo posto naturale (A♥ **2♥** 3♥ 4♥ ...) vale come 2, non come matta: il burraco resta pulito.

**Proposte**
- 108 carte: due mazzi francesi e 4 jolly. 11 carte a testa, due pozzetti da 11, una carta scoperta, 41 nel tallone.
- Compagni seduti di fronte. Il mazziere ruota a ogni smazzata.
- Turno: pesca dal tallone oppure raccogli tutti gli scarti, cala o attacca se vuoi, scarta una carta.
- Chi raccoglie un solo scarto non può riscartare quella stessa carta.
- Combinazioni: almeno 3 carte uguali, oppure scala di almeno 3 dello stesso seme. L'asso vale prima del 2 o dopo il K, senza giro.
- Niente gruppi di soli 2 o jolly.
- Si attacca solo alle combinazioni della propria coppia. In una scala, la carta vera sostituisce la matta, che si sposta a un'estremità libera.
- Burraco: almeno 7 carte. Pulito 200, sporco 100.
- Pozzetto, uno per coppia: chi finisce le carte calando lo prende e continua il turno; chi le finisce scartando lo gioca dal turno successivo.
- Chiusura, +100: servono pozzetto preso, almeno un burraco e uno scarto finale che non sia una matta. L'app impedisce le mosse che lascerebbero il giocatore bloccato.
- La smazzata finisce anche quando nel tallone restano 2 carte.
- Valori: jolly 30, 2 = 20, asso 15, da K a 8 = 10, da 7 a 3 = 5. Le carte in mano si sottraggono. Pozzetto non preso: -100.
- A fine smazzata, chi ha raggiunto il traguardo con più punti vince. In parità si gioca un'altra smazzata.

## Esperienza

1. L'host scrive il nome, sceglie il traguardo, crea il tavolo e condivide il link.
2. Gli altri aprono il link, scrivono il nome e scelgono un posto libero. A 4 presenti l'host avvia.
3. Ricaricando la pagina si ritrova il proprio posto. Da un altro dispositivo si tocca il proprio nome e si conferma "Sono io".
4. Se qualcuno manca, la partita aspetta.

Si gioca a tocchi: selezioni le carte, poi tocchi "Cala", una combinazione o gli scarti. "Annulla" riporta a dopo la pescata, finché non hai scartato o preso il pozzetto. 

**Ordine della mano.** Automatico per seme (predefinito: cuori, quadri, fiori, picche, dal 3 all'asso) o per valore, con jolly e pinelle in fondo a destra. Anche manuale: si trascina la carta col mouse, o dopo una pressione prolungata su smartphone; il tocco breve seleziona. Dopo uno spostamento l'ordine scelto resta, anche ricaricando, e le carte nuove arrivano in fondo a destra. "Ordina" torna all'automatico. Le carte appena pescate restano evidenziate fino allo scarto.

**Stile.** Panno verde scuro quasi piatto. Carte avorio con numero e seme grandi nell'angolo, figure senza illustrazioni. Quattro colori: cuori rossi, quadri arancio, fiori verdi, picche nere. Segno dorato sulle matte. Burraco pulito con bordo dorato, sporco argento, sempre con la scritta. La zona della mano si illumina nel proprio turno. Animazioni brevi per pescata, calata e scarto.

```
Smartphone                      PC
+----------------------+        +--------------------------------+
| Noi 420     Loro 310 |        | Noi 420   Traguardo   Loro 310 |
|       Anna (11)      |        |            Anna (11)           |
| Luca (8)   Marco (5) |        | Luca     tallone  scarti Marco |
| [tallone] [scarti]   |        |  (8)                      (5)  |
| Loro: combinazioni   |        | Noi:             Loro:         |
| Noi:  combinazioni   |        | combinazioni     combinazioni  |
| [Cala]    [Annulla]  |        |                                |
| la tua mano          |        | la tua mano   [Cala] [Annulla] |
+----------------------+        +--------------------------------+
```

**Suggerimenti sulle mosse.** Nel proprio turno si illuminano le zone utili: "Pesca", "Raccogli", "Aggiungi qui", "Scarta qui".

**Chat.** Visibile a tutti e 4 i giocatori, mai privata, in ogni fase. Pulsante "Chat" in alto con il numero dei non letti; pannello sopra il tavolo su smartphone, a lato su PC. Testo libero fino a 200 caratteri e frasi rapide: "Bravo!", "Tocca a te", "Un attimo", "Che sfortuna!". Un messaggio nuovo compare per qualche secondo sul tavolo senza coprire la mano. I messaggi si salvano con il tavolo; si vedono gli ultimi 50.

## Come è fatto

- **Pagina:** HTML, CSS e JavaScript senza passaggio di build. Unica libreria: `supabase-js`, a versione fissata.
- **`regole.js`:** funzioni pure, stato e mossa in ingresso, nuovo stato o errore in uscita. Nessun contatto con rete o schermo.
- **Database:** una tabella `tavoli` con id casuale, versione e stato JSON. L'accesso diretto è chiuso; si passa da tre funzioni SQL: crea, leggi, aggiorna.
- **Chat:** seconda tabella `messaggi`, separata dallo stato: un messaggio non fa mai fallire una mossa.
- **Mosse simultanee:** l'aggiornamento riesce solo se la versione è quella attesa. Altrimenti il dispositivo rilegge lo stato e segnala che la mossa non è passata.
- **Tempo reale:** dopo ogni salvataggio un avviso sul canale del tavolo fa rileggere lo stato. Si rilegge anche tornando sulla pagina o recuperando la rete.
- **Errori di rete:** la mossa non salvata non viene mostrata come fatta, e si può riprovare.
- **Pausa di Supabase:** un ping programmato da GitHub Actions. GitHub può sospenderlo dopo 60 giorni senza attività nel repository; in quel caso si riattiva a mano.

## Verifica

- Test automatici delle regole con `node --test`: combinazioni, matte, pozzetto, chiusura, punteggio e una smazzata completa simulata. Le carte devono restare sempre 108.
- Partita di prova con 4 browser contro Supabase vero, con ricarica a metà turno.
- Controllo visivo a 360x640, 390x844 e 1440x900.

## Modelli

Opus solo per il piano. Sonnet scrive e verifica (revisione). Haiku esegue i test.

## Lasciato a chi costruisce

Dettagli grafici minori e organizzazione interna del codice.
