# Burraco

Burraco online in quattro, a coppie, o in due, uno contro uno. Si gioca dal browser del telefono o del computer, senza installare niente.

Indirizzo: <https://volpegiocosa-rgb.github.io/burraco/>

## Come si gioca

### Creare il tavolo

1. Apri l'indirizzo, scrivi il tuo nome, scegli quanti siete (4 o 2), il traguardo (505, 1005, 1505 o 2005 punti) e tocca **Crea tavolo**.
2. Tocca **Copia link** e mandalo agli altri.

### In due

Ognuno gioca per sé, con la propria mano, i propri giochi e il proprio pozzetto. Le regole sono le stesse che in quattro. Quando siete seduti entrambi, chi ha creato il tavolo tocca **Inizia**.

### Scegliere le coppie

Chi riceve il link scrive il nome e tocca **Siediti** su un posto libero. I posti sono divisi in due riquadri: chi sta nello stesso riquadro gioca in coppia. Prima dell'inizio si può cambiare posto toccandone uno libero. Quando siete in quattro, chi ha creato il tavolo tocca **Inizia**.

### Il tuo turno

La zona della tua mano si illumina. Le scritte azzurre indicano cosa puoi toccare.

- **Pescare:** tocca il **Tallone**. Oppure tocca gli **Scarti** per raccoglierli tutti.
- **Calare un gioco:** tocca le carte per selezionarle, poi **Cala**.
- **Aggiungere carte:** selezionale, poi tocca il gioco con la scritta **Aggiungi qui**.
- **Annullare:** **Annulla** riprende le carte calate in questo turno, finché non scarti o prendi il pozzetto.
- **Scartare:** seleziona una sola carta, poi tocca gli **Scarti**. Il turno passa al giocatore successivo.

### Ordinare la mano

**Ordina** alterna l'ordine per seme e per valore. Per un ordine tuo, trascina una carta col mouse; sul telefono tienila premuta e poi trascinala. Da tastiera: Alt e le frecce.

### Punti

Alla fine di ogni smazzata compare il conto. Dalla seconda smazzata in poi, toccando i punti in alto si rivede il conto dell'ultima.

### Chat

Il pulsante **Chat** in alto apre i messaggi. Li leggono tutti i giocatori: non esistono messaggi privati.

### Tornare in una partita

Riapri lo stesso link: ritrovi il tuo posto. Da un altro telefono o browser apri il link, tocca il tuo nome e conferma con **Sono io**. Conserva il link: senza, il tavolo non si ritrova.

## Provare da soli

Crea un tavolo, poi apri il link in altre tre schede aggiungendo in fondo `&g=2`, `&g=3` e `&g=4`. Ogni scheda è un giocatore diverso.

## Se qualcosa non va

Il gioco salva le partite su Supabase (piano gratuito). Un'attività automatica su GitHub, chiamata **ping**, lo tiene attivo ogni tre giorni.

- **Supabase in pausa** (il gioco dà errore di connessione o del server): entra nel pannello di [Supabase](https://supabase.com/dashboard), apri il progetto e tocca **Restore project**. Aspetta qualche minuto.
- **Ping sospeso:** GitHub spegne le attività programmate dopo 60 giorni senza modifiche al progetto. Nella pagina del progetto su GitHub apri **Actions**, scegli **ping** e tocca **Enable workflow**, poi **Run workflow** per controllare che riesca.

**Attenzione: non cancellare mai le tabelle `tavoli` e `messaggi` su Supabase.** Contengono le partite e le chat, che andrebbero perse.

## Per chi modifica il codice

Servono Node.js e Google Chrome (in `/usr/bin/google-chrome`).

```
npm install
npm test        # regole, partita, rete
npm run e2e     # il gioco nel browser, con un Supabase finto
```

Per giocare in locale: `python3 -m http.server 8000`, poi <http://localhost:8000>.

`REALE=1 npm run e2e` esegue una partita di prova sul Supabase vero (lascia un tavolo nel database). Aggiungendo `BASE=https://volpegiocosa-rgb.github.io/burraco/` la prova usa il sito pubblicato.
