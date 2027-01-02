# Roulette Wheel Demo

A desktop-first European roulette prototype with Blender-authored GLB models and a fixed-step Rapier simulation. React and Three.js load and display the exported assets. The European pocket order and colors live in `shared/games/common/roulette.ts`.

## Run

Requires Node.js `^22.18.0`, `^24.11.0`, or `>=26.0.0`.

```sh
npm ci
npm run dev
```

Open [/?demo=prod](http://127.0.0.1:5191/?demo=prod) to preview the production flow from the casino entrance through room creation or joining. The preview uses the local room server when run through the development server. Open [the development panel](http://127.0.0.1:5191/) to choose a game, or go straight to one with `/?demo=roulette` or `/?demo=splender-roulette` (`/?demo=other` lists the shared and not-yet-sorted previews). Pick a preview in the left panel and its play buttons and settings open right below it.

## Checks

```sh
npm run typecheck
npm run build
npm run diagnose:physics
npm run check_app_before_push
```

`npm run check_app_before_push` runs the type check, the build, the unit tests (`test:scaffold`), the server integration tests (`test:server`), the React screen tests (`test:ui`), the layout tests that run in a real browser (`test:browser`, Vitest Browser Mode) and the browser E2E tests (`test:e2e`, Playwright) in that order. It stops at the first failing step and prints its name. Run it before pushing.

The physics diagnostic runs 50 seeded starts at 30, 60 and 144 FPS, then 50 consecutive launches at 60 FPS. It checks that each ball settles inside the pocket band and that the observed result is one of the 37 European pockets.

## Add an asset to the dev lab

```sh
npm run scaffold:asset -- <game-id> <kind> <name>
```

`<game-id>` is `roulette`, `splender-roulette` or `grand-seven`, `<kind>` is `3d`, `effect`, `ui` or `state`, and `<name>` is lowercase kebab-case. The command creates a demo screen under `src/app/dev-lab/demos/` and a test under `tests/scripts/`, and adds the entry to the asset registry, the dev lab catalog and its view list. Then write the asset itself and point the registry `source` at its files.

## Rebuild the roulette models

The browser loads the prebuilt assets in `public/roulette`. Use Python 3.13 when editing and regenerating them.

```sh
python3.13 -m venv .venv-roulette
. .venv-roulette/bin/activate
python -m pip install -r scripts/roulette-model/requirements.txt
python scripts/roulette-model/build.py
```

For the expanded Jewelry wheel, add `--variant jewelry`; it writes the 44-pocket GLB and matching editable `roulette-jewelry.blend`.

To rebuild all three wheels, run them in this order (the American build also writes `roulette.blend`, so the European build goes last):

```sh
python scripts/roulette-model/build.py --variant american --renders none
python scripts/roulette-model/build.py --variant jewelry --renders none
python scripts/roulette-model/build.py
```

The table GLB is rebuilt with `python scripts/table-model/build.py`.

The generator writes the wheel and ball GLBs and the studio HDR environment to `public/roulette`. It saves the editable scene, finish textures, and review images to `assets/roulette-review`. Use `--renders none` for a model-only export, or `--renders final` for the seven assembled views.

Use the ホイール button in the INTEGRATED LAB panel to open the wheel-only preview and log rendering metrics to the browser console. The same panel opens the betting board, chip, and table previews.

[Model and browser verification report](assets/roulette-review/REPORT.md)

# Bet board input

Use the BETボード button in the INTEGRATED LAB panel for the interactive board. The development board demo includes hit-test diagnostics.

Drag chips onto the layout to place wagers. Pointer raycasting identifies the board surface, then the input helper resolves the nearest valid wager area. Street and six-line wagers use the near-player edge only; the far edge remains part of the number cells. Stop betting to lock the session. The wager ledger is local to this board demo and is not shared with the wheel, table, or chip demos.

[Bet board verification report](assets/bet-board-review/REPORT.md)

## Integrated table preview

Open `/` to view the integrated roulette wheel, betting layout, and chip trays on the modeled table. The テーブル button in the INTEGRATED LAB panel opens the standalone table model. Both use the same meter-based X/Z layout anchors and Y-up felt datum in `src/games/common/scene/table-model.ts`.

The integrated scene loads `public/table/casino-table.glb`, `public/roulette/roulette-wheel.glb`, `public/roulette/roulette-ball.glb`, and `public/chips/casino-chip.glb`, with `public/roulette/salon.hdr` as the shared environment image. The table model includes a walnut top and legs, green felt, a padded armrest, brass trim, and divided chip trays. The betting layout is drawn as a canvas texture from shared data; it is not a GLB. The table GLB is 3.0 × 1.48 m, with the felt at Y=0 and tray contact surfaces at Y=0.016 m.

The four camera buttons switch between table, wheel, betting layout, and result views. Select denominations in the bottom panel, then drag the selected chips from the player tray to the board. Undo and fullscreen are available in both modes. In development, `/` shows the player selector, round controls, FPS, and rendering counters. To play at a table, create a room from `/?demo=prod` and start the game.

The BET panel displays the full balance. Select denominations to stack the chosen chips on the felt in front of the board. Drag any stack or tap a wager to place the entire selection. You can verify the control in the development table at `/`.

The development table also offers payout previews for the winning-number dolly, on a shared chip stack or directly on the felt. Rebuild its model with `python scripts/dolly-model/build.py` using bpy 5.3.0.

The table is built from Blender source in `scripts/table-model/build.py`. The application loads prebuilt GLB assets from `public/`; Python and Blender are only needed when editing and regenerating the models. A Node-based layout and asset diagnostic can be run without browser automation:

```sh
node --experimental-strip-types scripts/table-diagnostics.mjs
```

[Integrated table verification report](assets/table-review/REPORT.md)

# Roulette

## Cloudflare deployment

Pushes to `main` run [the deployment workflow](.github/workflows/deploy.yml).
Every push deploys both Pages and the Worker with its Durable Objects, so
neither side is left behind. Deploying the Worker disconnects the players, who
reconnect automatically, so merge into `main` when nobody is playing.

The GitHub `production` Environment supplies `CLOUDFLARE_API_TOKEN` as a secret
and `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_PAGES_PROJECT` as variables. The last
two values can also be supplied as environment secrets. Pages serves `dist/`
and is created with `main` as the production branch if the project is absent.
The Worker uses `server/prod/wrangler.jsonc` to provision the SQLite-backed
Durable Object. The workflow reads the account's `workers.dev` subdomain to
build the Pages WebSocket URL and allows the production `pages.dev` origin
on the Worker. The account needs an active `workers.dev` subdomain, and the
token needs permission to read the subdomain, deploy Workers, and manage Pages.

Production rooms are limited as follows. A room with nobody connected for 24 hours is
deleted with its saved data. Creating rooms is limited to 5 per minute for each
client IP address by the Workers Rate Limiting binding (`ratelimits` in
`server/prod/wrangler.jsonc`, Wrangler 4.36.0 or later). Its counts are
approximate and kept per Cloudflare location, and people who share an address
share the limit.

Open `/` on the deployed Pages project to enter the casino. Click the VIP doors and use the reception desk to create a room or join using its ID. Demos and debug controls are available in development.
The common room (`ROOMS`) saves members and reconnect tokens, and the ROULETTE
table (`ROULETTE_ROOMS`) saves bets and balances. If the runtime restarts
mid-spin, the table keeps its bets and offers a retry. A room saved by the
previous version with a ROULETTE match in progress returns to the casino floor
with its members and NPCs.

After the workflow reaches the default branch, run it manually from `main`
with `target=pages`, `target=worker`, or `target=all`.

```bash
gh workflow run deploy.yml --ref main -f target=all
```
