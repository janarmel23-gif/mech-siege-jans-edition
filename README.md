# Mech Siege: Jans Edition

A 3D base-building strategy game with robots, played in the browser. You build a base on a tropical island, train an army of battle bots, and raid other players online. Your account and progress are saved to Google Sheets.

Made with **Three.js** (3D), **TypeScript**, **Vite**, **Express** and **Socket.io**. All the 3D models, sounds and music are generated in code, so there are no asset files to download.

---

## Features

**Your base**
- A realistic 3D island with beaches, cliffs, forests, palm trees, swaying grass and flowers. The water has shore foam, caustics and sun glints, and clouds and seabirds drift overhead.
- 25+ buildings, including a Command Core, mines, storages, Barracks, Lab, Forge, Mech Hangar, Drone Bay, Alliance Beacon and Squad Foundry.
- Defenses include the Thorn Pylon and Scatter Cannon. There are also walls and traps.
- **Build menu** with 5 tabs:
  - Buildings
  - Army: research, robots and squads
  - Equipment
  - Pets
  - **Upgrades**: every builder job in progress, plus every building you can upgrade right now, grouped and sorted. Each row has *Show* and *Upgrade* buttons. Tap the 🔨 builders chip to open it.
- Upgrade timers with a builder scaffold, finishing early with gems, and a placement grid you can drag on.

**Your army**
- 10 robot troops, from the Scrapper and Gunner up to the Cryo Walker and Tesla Colossus. There are also 5 spells, including the Overdrive spell (Core 17).
- **12 squads**: groups of troops trained and deployed together for less housing space. Squads unlock with the Squad Foundry at Command Core 8, and from Command Core 19 each squad gets a special ability. Examples:
  - Salvage Squad
  - Breacher Squad
  - Airship Squad
  - Wraithling Swarm
  - Medic Squad
  - Cryo Escort
  - Juggernaut Squad
  - Sky Convoy
  - Colossus Squad
- **6 hero robots**: Titan Brawler, Volt Ranger, Hover Wraith, Aegis Core, Lancer Prime and Inferno Drake.
  - Each has an ability, 2 equipment slots, a pet and skins.
  - Equipment includes the legendary Cryo Cleaver.
- Defense troops and Guardians protect your base while you are offline.

**Battles and online play**
- Matchmaking against real player bases, with bot bases when no player is available.
- The server re-runs every battle from your inputs, so results can't be faked. Every battle can be watched as a replay.
- Practice battles, friendly challenges, Revenge, and a battle log with Replay and Share.
- Trophy leagues, including Legend leagues, a leaderboard, and a Star Bonus.

**Social**
- Real-time Global and Alliance chat.
- Chat messages can be translated on your device (in Chrome).
- Friends, alliances (create, join, donate, upgrade the beacon), and player profiles.

**Progression and events**
- Mech Journey quests, a Season Pass, magic items and power cells.
- **Gems**: a **Gem Extractor** building slowly makes gems (raiders cannot steal them). You can finish any upgrade instantly with gems ("💎 Instant"), or use "Rush all" in the Build menu's Upgrades tab.
- **Auto-arrange**: lays out your whole base in one tap, in a hybrid, trophy or farming style (Profile → Layouts).
- **Shop** with six sections:
  - Offers: special bundles, seasonal packs and 4 daily deals that change at midnight
  - Gems & Medals: spend gems, or Citadel Credits earned in alliance wars
  - Decorations: statues, fountains, banners and more that you buy once and place in your base
  - Fancy Shop (Command Core 10): Chrome Statue, Engineer Bust and glowing core auras, paid for with Starshards
  - Trader (Command Core 6, gem offers from Core 8): 5 offers that refresh every Tuesday, plus event offers in December
  - Sceneries: change the whole look of the island (tropical, autumn, twilight, frozen, ember)
- Gems can be bought with real money through PayMongo (GCash, Maya, cards, QR Ph). Purchases stay off until `PAYMONGO_SECRET_KEY` and `PAYMONGO_WEBHOOK_SECRET` are set on the server; see `server/payments.ts`. Everything else in the shop uses in-game currencies.
- **Frostfall**, the December winter event, with:
  - snow on the island
  - a daily gift calendar
  - a Frost Shop
  - the Cryo Walker and the Cryo Cleaver

**Realistic look**
- Robots are built like real machines: hip, knee and ankle joints with hydraulic pistons, armour plates, sensor heads, back power packs. Knees bend as they walk.
- The airship is a ribbed canvas dirigible with tail fins, engine pods with propellers and a robot crew in the gondola. Drones are proper quadcopters.
- Defenses are detailed weapons: cooled autocannon barrels with muzzle brakes, sandbagged mortar pits, braced lattice watchtowers, missile pods, ceramic tesla insulators.
- Every surface has procedural detail made in the shader (no texture files): weathered metal, chipped paint, concrete, masonry walls, bark and leaves. The island has natural trees, mossy boulders, gravel paths and water that reflects the sky.

**Audio and settings**
- Background music made in code, with separate tracks for the menu, your base and battles. There are also sound effects.
- **Graphics settings**: Low, Medium, High and Ultra presets, plus individual options for resolution, shadows, bloom glow, anti-aliasing, **surface detail** (panel seams, rivets, worn paint, masonry, wood grain and leaves), **ambient occlusion** (soft contact shadows), grass and flowers, clouds and birds, an FPS limit, brightness and an FPS counter. Changes apply instantly and are remembered.
- Music and sound on/off, and translation language.

**Phones, tablets and PCs**
- Works in any modern browser on Windows, macOS, Linux, Android, iPhone and iPad. Touch controls: drag to move the camera, pinch to zoom, tap to select.
- The layout adjusts to phones held upright or sideways, notches and rounded corners. Windows fill the screen on small phones.
- **Install it like an app** (see below). It gets its own icon and window, and opens full screen.

---

## Run it locally

You need **Node.js 22.18 or newer**. Node runs the `.ts` server files directly, so there is no compile step for the server.

Install:

```powershell
npm install
```

Then pick one of these.

**A) Play the built game (one server):**

```powershell
npm run build
npm start
```

Open http://localhost:3001

**B) Development with hot reload:**

```powershell
npm run dev
```

Open http://localhost:5173 (the API runs on port 3001).

**Run the tests** (battle determinism, economy balance, all 12 squads, plus a full server test of accounts, PvP, chat, friends and alliances):

```powershell
npm test
```

Without Google Sheets settings, data is saved to `data/db.json`. Delete that folder to start fresh.

### Testing with lots of resources

To make new accounts start rich (for testing only):

```powershell
$env:DEV_RICH='1'; npm start
```

---

## Google Sheets setup (for storing accounts and progress)

1. Create a new Google Sheet. Copy its ID from the URL: `https://docs.google.com/spreadsheets/d/<THIS PART>/edit`
2. In the [Google Cloud Console](https://console.cloud.google.com/):
   - create a project
   - enable the **Google Sheets API**
   - create a **Service account**
   - under *Keys*, choose *Add key → JSON* and download the file
3. Share your Google Sheet with the service account's email address (it looks like `name@project.iam.gserviceaccount.com`). Give it **Editor** access.
4. Copy `.env.example` to `.env`. Fill in these values:
   ```
   GOOGLE_SHEET_ID=your-sheet-id
   GOOGLE_SERVICE_ACCOUNT_EMAIL=name@project.iam.gserviceaccount.com
   GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
   ```
   Take the `client_email` and `private_key` values from the JSON file. Keep the `\n` sequences in the key.
5. Start the server. It creates the tabs *Accounts*, *Players*, *Battles*, *Chat* and *Alliances* by itself, and saves changes in batches every few seconds.

Passwords are hashed with scrypt. Only the hash and salt are stored, never the password.

## Account security

- **One device at a time.** Logging in on a new device signs the old one out at once, with a message telling the player why.
- **Sign-ins last 30 days.** Only a SHA-256 fingerprint of each session token is saved in the database, so a leaked sheet cannot be used to log in.
- **Password rules** for new passwords: 8-100 characters, not the username, not a common password.
- **Brute-force limits:** 5 wrong passwords per name and network locks that pair for 10 minutes, 20 per account for 15 minutes; 5 new accounts per network per hour; 300 API requests per minute per network.
- **Forgot password with an emailed code.** Players add an email in *Profile → Settings → Account security* and confirm it with a 6-digit code. If they forget their password, *Forgot password?* on the log-in screen emails a code to that address; the code plus a new password signs them in and signs out every other device. Codes expire after 10 minutes, allow 5 tries and work once. The answer is the same whether or not an account exists.
- **Browser security headers:** Content-Security-Policy, X-Frame-Options, HSTS (on HTTPS), Permissions-Policy and Cross-Origin-Opener-Policy.

### Email setup (Brevo, free: 300 emails a day)

1. Make a free account at brevo.com.
2. Under *Senders, domains & dedicated IPs → Senders*, add and verify the address the codes come from (for example a Gmail address you own).
3. Under *SMTP & API → API keys*, create a key.
4. On the server set `BREVO_API_KEY` to that key and `MAIL_FROM` to the verified address, then restart.

Without them, a local dev server prints codes in its log, and a server on Render answers that email is not set up yet.

> **Never commit `.env` or the service-account JSON file.** Both are already listed in `.gitignore`.

---

## Put it online

### Option 1: Render (recommended, everything in one service)

This repo includes `render.yaml`.

1. Push the repo to GitHub.
2. On [Render](https://render.com), choose **New → Blueprint** and pick the repo.
3. Fill in the secret values when Render asks:
   - `GOOGLE_SHEET_ID`
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `GOOGLE_PRIVATE_KEY`

Render runs `npm install && npm run build`, then `npm start`. The game and the API are both served from the same address.

> On Render's free plan the disk is wiped on every restart. Use Google Sheets there, or accounts will be lost.

You can also do it by hand: create a **Web Service** with build command `npm install && npm run build` and start command `npm start`.

### Option 2: Client on GitHub Pages, server somewhere else

GitHub Pages can only host static files, so the server (API and chat) must run on a host such as Render, Railway or Fly.

1. Deploy the server (Option 1). Set `CORS_ORIGINS=https://<your-user>.github.io` on it.
2. In your GitHub repo, open *Settings → Secrets and variables → Actions → Variables*. Add the variable `VITE_SERVER_URL` with your server's address (for example `https://mech-siege.onrender.com`).
3. In *Settings → Pages*, set the source to **GitHub Actions**.
4. Push to `main`. The workflow in `.github/workflows/pages.yml` builds the client with `VITE_BASE=/<repo-name>/` and publishes it.

---

## Install on a phone or PC

The game is a Progressive Web App, so it installs straight from the browser. There is no app store.

| Device | How to install |
| --- | --- |
| Android (Chrome, Edge, Samsung Internet) | Tap **📲 Install app** on the login screen or in Settings. Or open the browser menu ⋮ → *Install app* / *Add to Home screen*. |
| iPhone / iPad (Safari) | Tap **Share** ⬆️ → **Add to Home Screen** → **Add**. The **📲 How to install** button shows these steps. |
| Windows / macOS / Linux (Chrome or Edge) | Click **📲 Install app**, or the install icon ⊕ at the right end of the address bar. The game gets its own window, a Start menu / Dock entry and a desktop shortcut. |

Notes:
- Installing needs the game to be served over **https** (any host from "Put it online" works) or from `localhost`. On a plain `http://` LAN address, browsers will not offer to install.
- The service worker (`client/public/sw.js`) caches the game files, so the installed app starts instantly. Your village is stored on the server, so playing still needs an internet connection.
- After you deploy a new version, players get it the next time they open the game. When you change `sw.js`, change its `VERSION` too.
- To redraw the app icons, run `node scripts/make-icons.mjs`.

---

## Project layout

```
client/    browser game: 3D engine, village, battle view, HUD and panels
shared/    game data, economy rules and the battle simulation (used by client and server)
server/    Express API, Socket.io chat and presence, storage (Google Sheets or JSON file)
scripts/   dev runner and tests
```

## Environment variables

| Variable | What it does |
|---|---|
| `PORT` | Server port (default `3001`) |
| `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` | Google Sheets storage. Leave empty to use `data/db.json` |
| `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET` | Turn on real-money gem packs through PayMongo (test keys `sk_test_...` first). Optional `PAYMONGO_METHODS`, e.g. `gcash,paymaya,card,qrph` |
| `BREVO_API_KEY`, `MAIL_FROM` | Send email codes (confirm email, forgot password) through Brevo. Optional `MAIL_FROM_NAME` (default "Mech Siege") |
| `TESTER_USERS` | Comma-separated usernames whose resources and gems are refilled on every request, for testing |
| `CORS_ORIGINS` | Comma-separated list of other sites allowed to use the API |
| `DEV_RICH` | `1` makes new accounts start with lots of resources (testing only) |
| `VITE_SERVER_URL` | Build time: server address, when the client is hosted somewhere else |
| `VITE_BASE` | Build time: base path, for example `/repo-name/` for GitHub Pages |

## License

MIT
