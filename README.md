# Wildwood — Forest Snake Club

Wildwood is a real-time forest-themed Snake game for 2–6 anonymous players. The frontend is Vite, React, and TypeScript; Convex synchronizes rooms, player presence, turns, snapshots, and the global leaderboard. The standalone solo game at `/classic.html` runs without Convex or a network connection.

## Run the existing project

You need Node.js 18 or newer.

1. Install the dependencies:

   ```bash
   npm install
   ```

2. The root `.env.local` is configured for the supplied Convex deployment:

   ```dotenv
   VITE_CONVEX_URL=https://disciplined-squid-604.convex.cloud
   VITE_CONVEX_SITE_URL=https://disciplined-squid-604.convex.site
   ```

   `VITE_CONVEX_URL` is used by the browser client. The app does not currently call HTTP Actions, so `VITE_CONVEX_SITE_URL` is provided for completeness and is not read by the frontend. Never put a deploy key or other secret in a `VITE_` variable.

3. If the Convex functions have not yet been deployed to this account, run:

   ```bash
   npx convex dev
   ```

   On first use, the Convex CLI asks you to sign in in a browser and select the existing project for this deployment. Keep the command running while developing; it watches and deploys backend changes to the development deployment. It may update `CONVEX_DEPLOYMENT` and the client URL in `.env.local` to the development deployment. That is expected for development. Do not select “create a new project” if you intend to use the supplied existing project.

4. In another terminal, start Vite:

   ```bash
   npm run dev
   ```

   Open the local URL Vite prints. To run the standalone game without Convex, open `/classic.html` (for example, `http://localhost:5173/classic.html`).

5. Validate a production build:

   ```bash
   npm run build
   ```

## Deploy Convex functions

To publish the functions to the existing production deployment, first make sure the Convex CLI is signed in to the account that owns `disciplined-squid-604`, then run:

```bash
npx convex deploy
```

If prompted, choose the existing Convex project and its production deployment. This deploys backend functions; it does not deploy the website. Do not run this command against a different project. No API key or deploy key is needed in source code.

After deployment, keep `VITE_CONVEX_URL` set to the supplied production URL to use that backend. For local development, use the development URL printed by `npx convex dev` instead. `npm run dev` and `npm run build` do not require a Convex login; Convex CLI commands may ask you to log in.

## Deploy the frontend for free

Deploy the static Vite frontend separately from Convex. In Vercel or Netlify, set the build command to `npm run build` and the output/publish directory to `dist`. Add this environment variable to the hosting project (and to preview builds if needed):

```text
VITE_CONVEX_URL=https://disciplined-squid-604.convex.cloud
```

Then deploy the site. No Convex login is needed in Vercel or Netlify; the frontend connects to the configured Convex deployment.

## Game and synchronization

- Four-letter room codes, room lifecycle, player presence, inputs, snapshots, and leaderboard scores live in Convex.
- The host starts a three-second countdown. All clients run the same seeded simulation at 8 ticks per second; direction changes are tagged with simulation ticks and sent in small batches.
- The host periodically publishes snapshots. Clients use live input subscriptions and snapshots to catch up or resynchronize.
- Heartbeats expire disconnected players and transfer host duties. Leaving during a match marks that snake out.
- Apples score 10, worms score 25, and rare golden fruit scores 50. Every five foods raises that snake's level and adds forest obstacles.
- Keyboard controls are arrows or WASD. On phones, swipe in any direction or use the on-screen arrows.

## Project layout

```text
src/                  React UI, canvas rendering, audio, and simulation
convex/schema.ts      Convex tables and indexes
convex/rooms.ts       Room, lobby, presence, and rematch functions
convex/game.ts        Batched tick inputs, snapshots, and match completion
convex/leaderboard.ts Global top-10 query
public/classic.html   Standalone single-player game
```
