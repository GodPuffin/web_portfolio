# Marcus Lee — Factory portfolio

A React, TypeScript, Vite, Three.js and Rapier portfolio with Neue Montreal typography, colored skill tags, light/dark themes, English and French text, and an automatic physics factory beside the introduction.

## Run locally

Requires Node.js 24 or newer.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite.

```sh
npm run build
npm run preview
```

The build produces `dist/`, and the footer shows the build date as the site's last update. Vercel uses the checked-in `vercel.json` to install and build the static site. Generated output and private Sites hosting configuration are not committed here.

## Factory

The approved layout in `web/approved-layout.json` contains 129 placed assets. Seventeen loose props remain dynamic rigid bodies. Alien arrivals feed the boxing machine; a magnetic crane with a simulated hanging cable transfers crates between belts; scanner junctions alternate between an articulated robot and launcher, and a ballistic launch into the hopper and exit route.

Conveyor traction acts only while cargo touches a belt. Gravity and collisions determine height, tilt, ramps, drops, and flight. Boxes stay visible through windowed machines, and machine transitions occur inside their shells. The alien on the box pile has flat collision soles, increased grip and damping, no bounce, and initial clearance above its supporting box.

The factory starts with its actual simulation already populated. While it loads, a small conveyor shows real progress; the physics warm-up runs in short chunks so the page stays responsive. Once ready, the factory assembles itself: the floor rises, then walls, machines, fixtures and cargo drop in from the back of the room toward the viewer while the camera settles, and production resumes when everything has landed. Wall lamps, traffic indicators, scanner spill and six distinct screens respond to the production state. Page-wide mouse movement gently changes the viewing angle, and in dark mode a small warm light follows the mouse over the factory, floating above it and rising over walls, machines, the glass tube and the swinging crane rather than glaring off them. The factory has no grabbing or scene controls; reduced motion displays its populated state without animation. Project and experience rows start collapsed, ease open and closed with a short staggered reveal, and toggle instantly with reduced motion. The theme follows the system until the visitor picks one; a picked theme and the chosen language persist across visits, and English is the default. On narrow phones the header drops the name and keeps only its buttons.

Rendering uses soft PCF shadows, neutral tone mapping, a tiled floor, a contact shadow under the slab, and clear physical glass with a lit rim. `web/factory-look.ts` adds post-processing in three quality tiers:

- **high:** ambient occlusion, a gentle tilt-shift at the top and bottom edges, and bloom on lamps and screens in dark mode, all over multisampled antialiasing.
- **medium:** occlusion and dark-mode bloom.
- **low:** draws directly without post-processing.

Desktop browsers start on high, touch devices on medium, and software renderers on low. If frames stay slow, the factory steps down a tier. Add `?quality=low`, `?quality=medium` or `?quality=high` to the URL to force a tier.

## Verify

```sh
npx playwright install --with-deps chromium
npm run test:e2e
```

The suite checks both production routes, startup cargo, the assembly intro, project and experience row animations, rendering quality tiers, physics continuity, ramps and free flight, crane and arm transfers, alien stability, themes, the cursor light, both languages, reduced motion, responsive layout, and the footer. To use an existing Chromium installation, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its executable path. Diagnostic hooks exist only in development builds.

## Share card

`public/og-card.jpg` is the 1200×630 image shown when the site is linked. To redraw it from the current factory, start the dev server with `npm run dev -- --port 5174`, then run `npm run og-card`. The card's text lives in `scripts/og-card.mjs`. Its tags point at the production site; a Vercel preview build points them at the preview's own copy, so the card shows in Vercel's preview tools before it reaches production.

## Assets

The Kenney Factory Kit models are included for a self-contained build. See `public/models/LICENSE.txt` for the asset license.
