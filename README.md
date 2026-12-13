# HAPanel

Et veggpanel for [Home Assistant](https://www.home-assistant.io/), laget for nettbrett og veggskjermer. Panelet er en ren nettleserapp (Vite, vanilla JavaScript) som kobler seg direkte til Home Assistant over WebSocket og kan installeres som PWA.

## Funksjoner

- **Vær** – værvarsel fra Yr for hjemmet og egne steder, med time- og dagsvarsel.
- **Belysning** – lys gruppert per rom, dimming, scener, plantegning med enhetene plassert på kartet, og ukeplaner.
- **Varme** – termostater med temperaturhjul, modus og vifte, plantegning og ukeplaner.
- **Ukeplaner** – legg inn tidspunkt ved å klikke i tidslinjen og dra punktene. Mandag kan kopieres til tirsdag–fredag. Planene lagres som automasjoner i Home Assistant (`hapanel_weekly_light_*` / `hapanel_weekly_climate_*`).
- **Veggpanelmodus** – nattdimming i et valgt tidsrom (et trykk på skjermen opphever dimmingen til panelet er tilbake på forsiden) og automatisk retur til forsiden etter inaktivitet.
- **Innstillinger** – språk (norsk/engelsk), måleenheter, rom og enheter, værsteder og veggpanel.
- **Tilkoblingsstatus** – grønn/rød prikk øverst til høyre. Trykk på den for å se siste enhetsoppdatering.

## Kom i gang

Krever Node.js 20 eller nyere.

```sh
npm install
npm run dev
```

Dev-serveren starter på <http://localhost:5173>.

### Tilkobling til Home Assistant

Panelet kan kobles til på to måter:

1. **Innlogging i nettleseren** – oppgi adressen til Home Assistant i tilkoblingsdialogen og logg inn som vanlig. Økten huskes til du logger ut.
2. **Konfigurasjonsfil** – kopier `hapanel.config.example.json` til `hapanel.config.json` og fyll inn:

   ```json
   {
     "serverUrl": "http://homeassistant.local:8123",
     "accessToken": ""
   }
   ```

   `accessToken` er et langtidsgyldig tilgangstoken fra profilen din i Home Assistant. Begge feltene er valgfrie. Uten token brukes innlogging i nettleseren.

`hapanel.config.json` er utelatt fra git fordi den kan inneholde et token. Den må aldri committes.

I dev-modus går lagring av ukeplaner via en lokal proxy i Vite (`scripts/vite-automation-proxy.js`), fordi API-et for automasjonskonfigurasjon i Home Assistant avviser forespørsler fra andre opphav. Proxyen godtar bare forespørsler fra localhost og leser `serverUrl` fra `hapanel.config.json`.

## Skript

| Kommando | Hva den gjør |
| --- | --- |
| `npm run dev` | Starter dev-serveren |
| `npm test` | Kjører regresjonstestene (`node --test`) |
| `npm run lint` | ESLint uten tillatte advarsler |
| `npm run build` | Bygger til `dist/` |
| `npm run preview` | Viser den bygde versjonen lokalt |
| `npm run deploy:homeassistant` | Bygger og kopierer `dist/` til Home Assistant |

## Deploy til Home Assistant

`npm run deploy:homeassistant` bygger appen og kopierer `dist/` til `\\HOMEASSISTANT\share\htdocs` over Samba (Windows/PowerShell). Panelet serveres derfra av webserveren som er satt opp i Home Assistant.

- En annen share kan oppgis med `-Share` til `scripts/deploy-homeassistant.ps1`.
- Brukernavn og passord til sharen kan settes med miljøvariablene `HAPANEL_DEPLOY_USERNAME` og `HAPANEL_DEPLOY_PASSWORD`.
- Filnavnene i `dist/assets` får byggenummer, så en hard refresh er nok til å laste ny versjon. Gamle filer blir liggende i `htdocs/assets` og kan ryddes manuelt.

## Prosjektstruktur

```text
src/
  App.js              Rammeverk: topplinje, faner, tilkobling og sideruting
  store.js            Felles tilstand og kommunikasjon med Home Assistant
  wall-panel.js       Nattdimming og automatisk retur til forsiden
  i18n.js             Tekster (engelsk/norsk) og locale
  api/                WebSocket-klient, innlogging, ukeplaner og Yr
  components/         Sidene og UI-komponentene
  styles/main.css     All styling
public/               Ikoner, manifest, service worker og plantegning
scripts/              Deploy-skript og Vite-proxy for ukeplaner
test/                 Regresjonstester
```
