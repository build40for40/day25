# Pineapple

Pineapple is Day 25 of 40 for 40, built live on Twitch on Friday 4 December 2026. It's a guest day with a Brand Director, and the problem is "Meetings that drift off topic", from our Brand Director guest. Work is tracked on the Superthread `day25` board.

- **Form factor:** a web app for iPhone and iPad, with an AI check behind it. The kickoff picks were database, agent and phone app, and the brief settled on the web app with no database for the MVP.
- **Live at:** https://build40for40.com/pineapple/. Old `/day25/` links redirect there. The repo and the Worker are still called `day25`.
- **Licence:** MIT (`LICENSE`).

Shared 40 for 40 context, services and rules live in `../AGENTS.md`.

**Brand:** read `brand/brand.json` before building any UI or writing anything users will see. Use the names in `brand/tokens.css` (`--bg`, `--ink`, `--glow`, `--font-display`) instead of raw hex codes, so the branded look can replace the plain UI without layout changes. The direction is "Painted Pop", draft one. The PINEAPPLE wordmark moves: see `motion.wordmarkPour` in `brand/brand.json` and `brand/motion.css`. It is a base standard to play with, not a rule. The page (`apps/landing/src/client/index.html`) links `brand/tokens.css` and `brand/motion.css` straight from `brand/`, so a change there reaches the app on the next build. The app shows the cut-out renders in `apps/landing/public/brand/`.

## Layout

A pnpm workspace, so the day can add artifacts without restructuring.

- `apps/landing`: the app, served by a Cloudflare Worker named `day25`.
  - `src/client/`: the page. Vite builds it into `dist/pineapple/` with `/pineapple/` as its base, and wrangler runs that build itself before every dev, deploy, dry run and preview upload. Static files that skip the bundler go in `public/` and are served under `/pineapple/`. `dev-audio.html` is a mic check page at `/pineapple/dev-audio`. `/pineapple/?debug` swaps the mic for a fake transcript with buttons, a fast clock, fake or real judges and the live state and judgments (`?debug=mic` keeps the real mic).
  - `src/worker.ts`: the Worker, which only runs for `/pineapple/api/*` (`assets.run_worker_first`). It routes to `src/routes/`, and every route reads its body with `readJson` from `src/http.ts`, which answers 413 past the route's cap.
  - `src/api-types.ts`: the request and response bodies of `/session`, `/brief` and `/check`, shared by the Worker and the page (`src/client/api.ts`).
- `packages/drift`: the shared types (`Brief`, `Utterance`, `Judgments`, `Verdict`), the meeting state machine and its config. Pure TypeScript, no browser or network code.
- `packages/judges`: the AI calls, `writeBrief` (Claude) and `judgeDrift` (TypeSafe). Runs in the Worker and in Node.
- `evals`: the eval runner, `pnpm eval`. Transcripts go in the gitignored `evals/transcripts/` and results in `evals/out/`.

Packages export their TypeScript source directly, with no build step.

`pnpm-workspace.yaml` lists the packages, the only lockfile is the root `pnpm-lock.yaml`, and the pnpm version is pinned in the root `package.json`. Run `pnpm install` from the root and `pnpm --filter <package> add <dep>` to add a dependency. Never npm or yarn, and never a `package-lock.json`. A new dependency with an install script needs an entry under `allowBuilds` in `pnpm-workspace.yaml`.

## Commands

- `pnpm dev`: the page and `/pineapple/api/*` together at http://localhost:8787/pineapple/, rebuilding the page when `src/client/` changes. Keys come from `apps/landing/.dev.vars` (see `.dev.vars.example`), and a route answers 503 when its key is missing.
- `pnpm test` and `pnpm typecheck`: across the whole workspace.
- `pnpm eval`: run the evals with the keys in the root `.env`, against the real Anthropic API.
- `pnpm run deploy`: deploy as the `40for40` wrangler profile. CI does this on every push to `main`.
- Run wrangler as `pnpm --filter landing wrangler <args>`, never `npx wrangler`.

## CI and CD

`.github/workflows/ci.yml` runs on every PR and every push to `main`. PRs get a preview link in a comment once the Worker exists, which is after the first deploy. The `check` job runs the typecheck, tests and a wrangler dry run. Pushes to `main` deploy, using the `CLOUDFLARE_API_TOKEN` organisation secret, and send `ASSEMBLYAI_API_KEY`, `ANTHROPIC_API_KEY` and `TYPESAFE_API_KEY` to the Worker as secrets.

## The problem

Meetings run long and wander off topic, and nobody wants to be the one who drags everyone back. At Wieden+Kennedy, brainstorms had a safe word for this: pineapple. Anyone could say it when the room drifted, and nobody took it personally. Most teams don't have a pineapple, and the one person who might say it is too polite or too junior to do it.

## What we're building

Pineapple, a meeting wrangler for agencies (branding and creative studios) and their clients. You brief it on the meeting's purpose and desired outcome, it listens, and it lights up a pineapple when the room drifts off topic. The landing page is the product: someone should be able to open it on Monday and use it.

## From the brief and plan

From the "Day 25 - plan & brief" page on Superthread.

### The MVP

- **In person only, one language.** Open the site in a browser on a laptop or iPad on the table and grant microphone access.
- **Brief it first.** Give it the purpose and desired outcome by voice or by pasting text. An agenda is optional. Outcomes matter more than the agenda.
- **Two activations:** listening, then goal set. Before the goal is locked in it's in "chaos mode".
- **Live speech to text,** chunked and sent to an AI check that answers pineapple or no pineapple. A few seconds of latency is fine.
- **A graduated grace period, then a pineapple.** On track shows a quiet working cue (green, a waveform). The pineapple starts to ripen while the room gets 45 seconds before the warning. Then a visual cue says you're in pineapple territory and a pineapple is coming in 60 seconds unless the room gets back on topic. Then the pineapple lights and says "Pineapple", again every minute until the room is back on track. A soft chime plays once as the room starts to drift, and the rest is visual. Too much chitchat counts as drift too.
- **Minimal UI:** one big button, the pineapple, and clear instructions that can collapse.
- **Stats are just the pineapple count for that meeting,** shown when it ends. Nothing is remembered, so no database, no login.
- **Never store transcripts.** Transcript text goes to TypeSafe and Anthropic for the checks and nowhere else.
- **Safety limits:** a time cap per meeting, and the credit we put into AssemblyAI is the budget, since transcription costs money and people will leave it on.

### Decided

- Agencies are the audience, for a sharper story and clearer branding.
- In-person meetings first. Remote, Zoom or a desktop widget (like Granola) is later.
- Simple beats clever, but drift isn't a straight on or off: there's a grace period, then a warning, then the pineapple.
- Leaning towards no manual pineapple button. If there is one, only the meeting creator controls it.
- Work split: one person on branding and landing page concepts from the brand guidelines, one on architecture and the live transcription flow. A plain big-button UI gets built first and the branded UI replaces it at an agreed time.
- 25 transcripts of our own plan and brief meetings are available, so evals exist from the start.

### Settled on the day

- Internal and client meetings both. It doesn't change the design.
- It plays back its understanding of the brief before it starts, with a chance to edit.
- Anyone can say "pineapple". If the pineapple isn't lit, that lights it and marks the moment in the transcript as drift the model missed, which feeds the evals. If it's already lit, nothing happens.
- Claude reads the whole briefing to write the brief (purpose, outcome, context, agenda), then TypeSafe judges drift against it. `docs/architecture.md` has the details.

### Open questions

- What exactly counts as drift? The evals on the 25 transcripts are how we find out. This is the main technical risk.
- Which keyword works across languages, once it goes multilingual?

### Stretch goals

- A drift meter or gradual light instead of on or off.
- The cost of each pineapple, from attendee count and average salary.
- A "days since the last pineapple" style stat after the meeting.
- A timer and overtime warning, and a flag when objectives look unmet near the end.
- Multilingual support.
- A login, admin view and team leaderboards.
- Pineapple skins (sunglasses, a beret, a grey cinder block for boring companies) and a physical light.

### Next steps

- Get the new builder set up: install git (Homebrew or the Xcode tools) and clone this repo.
- Start the 3D pineapple for the landing page.
- Build the big-button UI and the live transcription flow in parallel.
