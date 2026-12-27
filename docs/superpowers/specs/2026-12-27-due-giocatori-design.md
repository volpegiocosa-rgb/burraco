# Burraco a due giocatori

Stato: approvato il 2026-12-27.

**Scopo.** Giocare anche uno contro uno. Chi crea il tavolo sceglie 2 o 4 giocatori (predefinito 4).

**Regole a 2.** Come a 4: ognuno ha mano, giochi e pozzetto propri; 11 carte a testa, due pozzetti da 11, stessi punti, traguardi e condizioni di chiusura.

**Fuori dal progetto:** partite a 3, bot, cambio del numero di giocatori a tavolo creato.

**Strade considerate.**
1. Il numero di giocatori è la lunghezza di `giocatori` e `mani`; la squadra resta `posto % 2` (scelta: i tavoli a 4 già salvati restano validi, database invariato).
2. Un campo `modo` e rami separati: più codice, nessun vantaggio.

**Schermo a 2.** Un solo avversario di fronte; titoli "I tuoi" e "Avversario"; punti "Tu" e "Avv.".
