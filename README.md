# Supermarket Rush

A 3D browser store-management game built with Three.js. You play the store
manager in a bright, low-poly supermarket: bill customers before they lose
patience, restock shelves from the store room, clean spills and pull expired
products. It runs entirely in the browser — no login, no backend; progress is
saved in `localStorage`.

## Play

- Desktop: move with **WASD / arrow keys**, tap objects with the mouse.
- Mobile: **tap the floor** to walk, tap objects to interact.
- Controls are on-screen: pause and mute buttons live in the HUD.

## Levels

Ten levels unlock one after another, each 90–150 seconds with a served /
money / happiness target and 1–3 stars:

1. Opening Day (billing tutorial)
2. Empty Shelves (restocking)
3. Spill Alert (cleaning)
4. Expiry Check (remove expired items)
5. Weekend Crowd (more customers)
6. Hire Help (assign a staff member to a task)
7. Festival Sale (very high demand)
8. Power Cut (one counter, dim lights)
9. Delivery Delay (limited stock)
10. Mega Rush (all challenges together)

## Develop

```bash
npm install
npm run dev      # Vite dev server
npm test         # node:test unit tests for levels, stars, storage and the simulation
npm run build    # production bundle into dist/
npm start        # serve dist/ + build info on 0.0.0.0:$PORT (default 3000)
```

## Structure

- `src/game/world.js` — pure simulation core (player, customers, billing, restock, spills, expiry, staff, stars)
- `src/game/levels.js` — level definitions and targets
- `src/game/layout.js` — shared world layout coordinates
- `src/game/storage.js` — localStorage progress (unlocked level, stars, mute)
- `src/game/audio.js` — WebAudio-synthesised sound effects
- `src/game/scene3d.js` — Three.js supermarket scene and sync from simulation state
- `src/game/game.js` — renderer, loop, input (keyboard + ray-picked taps)
- `src/ui.js`, `src/style.css` — screens, HUD and responsive styling
- `server.js` — tiny static server for the built game
