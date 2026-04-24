# Workspace

## Overview

pnpm workspace monorepo. Contains a fully-featured Chess Master web app built in pure vanilla HTML/CSS/JS (no TypeScript, no React framework).

## Chess Master App (`artifacts/chess-app`)

Pure vanilla JavaScript chess application with:
- **Auth system** — username/password stored in localStorage (no backend)
- **Play vs Stockfish** — 8 difficulty levels (Beginner to Master) using stockfish.js web worker
- **P2P multiplayer** — WebRTC via PeerJS, room codes, no server needed
- **Game Review / Analysis** — move quality classification (Brilliant/Best/Good/Inaccuracy/Mistake/Blunder) with accuracy %
- **Evaluation bar** — real-time engine score display
- **Move list** — full notation with quality icons in analysis
- **Deployable on GitHub Pages** — `dist/` folder after `pnpm --filter @workspace/chess-app run build`

Key files:
- `artifacts/chess-app/index.html` — full HTML structure (all screens)
- `artifacts/chess-app/src/style.css` — complete CSS (no Tailwind, pure CSS)
- `artifacts/chess-app/src/main.js` — all game logic (vanilla JS, imports chess.js)
- `artifacts/chess-app/public/stockfish.js` — Stockfish 10 engine for web worker

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
