# Fanta Scambi — progetto completo MVP API

Web app mobile-first installabile come PWA per confrontare due calciatori di Serie A. Include frontend, backend Node/Express, ricerca calciatori, recupero statistiche della stagione attiva, calcolo bonus/malus configurabile, storico locale lato server e diagnostica API.

## Requisiti
- Node.js 20 LTS o superiore (usa `fetch` e `AbortSignal.timeout`).
- Un account Sportmonks Football API v3 con accesso alla Serie A e alla stagione corrente.
- Per la pubblicazione: hosting Node.js con HTTPS e variabili d'ambiente.

## Avvio in locale
1. Estrai la cartella e apri un terminale al suo interno.
2. Esegui `npm install`.
3. Copia `.env.example` in `.env`.
4. Inserisci il token Sportmonks in `SPORTMONKS_API_TOKEN` dentro `.env` (mai nel frontend e mai in un repository pubblico).
5. Verifica `SPORTMONKS_SERIE_A_LEAGUE_ID` dal tuo account/provider se il valore predefinito non corrisponde alla lega del tuo piano.
6. Esegui `npm start` e apri `http://localhost:3000`.

Senza token il server si avvia e mostra lo stato “API da configurare”, ma ricerca e analisi live non sono disponibili.

## API interne
Tutte le risposte sono JSON.

| Metodo | Endpoint | Funzione |
|---|---|---|
| GET | `/api/health` | Stato server e configurazione provider |
| GET | `/api/season` | Stagione attiva individuata dalla lega |
| GET | `/api/players/search?q=lautaro` | Ricerca giocatori |
| GET | `/api/players/:id` | Profilo, statistiche stagione e indisponibilità restituite dal provider |
| GET | `/api/settings` | Bonus/malus predefiniti |
| POST | `/api/analyze` | Analizza scambio; body `{ "giveId": 123, "getId": 456, "scoring": {} }` |
| GET | `/api/history` | Storico analisi salvato in `data/history.json` |
| DELETE | `/api/history` | Cancella lo storico |
| GET | `/api/diagnostics` | Verifica token, lega e stagione |

## Cosa calcola già
- Ricerca dei calciatori nel catalogo accessibile al piano Sportmonks.
- Rilevamento della stagione attiva della lega configurata.
- Statistiche aggregate restituite per quella stagione: presenze, minuti, gol, assist, cartellini, autogol, rigori sbagliati e clean sheet quando presenti nel feed.
- Calcolo dei bonus/malus configurabili e differenza tra i due giocatori.
- Segnalazione delle indisponibilità se incluse nella risposta del provider.
- Cache breve lato server per ridurre le chiamate ripetute.
- Storico delle ultime 100 analisi.

## Limiti da conoscere — non spacciare il risultato per fantaconsiglio completo
Sportmonks documenta statistiche aggregate giocatore e filtri per stagione. La presenza dei singoli campi dipende da copertura, piano e risposta effettiva. I fantavoti/media voto ufficiali delle piattaforme italiane, le ultime cinque prestazioni con voto, la titolarità prevista, i rigori assegnati, i piazzati, la concorrenza per ruolo e il calendario con difficoltà fantacalcistica non sono garantiti da questo MVP.

Per questo il verdetto si chiama **indicatore bonus/malus parziale** e la risposta espone campi mancanti. Non vengono trasformati campi assenti in zero. Il motore restituisce `DA VALUTARE` quando non ha una base minima di dati. I valori iniziali del regolamento sono esempi e vanno sostituiti con quelli della lega.

## Prossimi collegamenti necessari per il motore completo
1. Verificare nel dashboard Sportmonks che la Serie A 2026/27 sia inclusa e che le chiamate a player statistics e sidelined funzionino sul piano.
2. Verificare i nomi e la copertura dei tipi statistici effettivi restituiti dal tuo account; il codice normalizza i nomi, ma non può recuperare dati che il piano non espone.
3. Scegliere una fonte autorizzata per fantavoti/media voto italiani, se desideri che il giudizio segua una specifica piattaforma.
4. Integrare fixtures e lineups per calendario, ultime gare e titolarità, quindi calibrare le proiezioni sulle prossime giornate.
5. Validare il modello su dati reali prima di mostrare un esito definitivo.

## Pubblicazione
Pubblica il progetto su un hosting che supporti Node.js (non solo hosting statico), imposta `SPORTMONKS_API_TOKEN`, `SPORTMONKS_SERIE_A_LEAGUE_ID` e `PORT` nelle variabili ambiente e abilita HTTPS. Apri l'URL in Safari su iPhone → Condividi → Aggiungi alla schermata Home.

## Fonti tecniche
- Sportmonks: [Player statistics](https://docs.sportmonks.com/v3/tutorials-and-guides/tutorials/statistics/players-statistics)
- Sportmonks: [Players endpoints](https://docs.sportmonks.com/v3/endpoints-and-entities/endpoints/players)
- Sportmonks: [Player statistic types](https://docs.sportmonks.com/v3/definitions/types/statistics/player-statistics)
- Sportmonks: [Serie A API coverage and plans](https://www.sportmonks.com/football-api/serie-a-api/)
