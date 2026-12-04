# Day 25

Day 25 of 40 for 40, built live on Twitch on Friday 4 December 2026. It's a guest day with a Brand Director, and the problem is "Meetings that drift off topic", from our Brand Director guest. Work is tracked on the Superthread `day25` board.

- **Form factor:** a web app for iPhone and iPad, with an AI check behind it. The kickoff picks were database, agent and phone app, and the brief settled on the web app with no database for the MVP.
- **Live at:** https://build40for40.com/day25/.
- **Licence:** MIT (`LICENSE`).

Shared 40 for 40 context, services and rules live in `../AGENTS.md`.

## Layout

A pnpm workspace, so the day can add artifacts without restructuring.

- `apps/landing`: the landing page. Plain HTML in `public/day25/`, served as static assets by a Cloudflare Worker named `day25`. The folder is named after the URL path so the files match it.
- `apps/`, `workers/` and `packages/`: where the day's other apps, Workers and shared code go.

`pnpm-workspace.yaml` lists the packages, the only lockfile is the root `pnpm-lock.yaml`, and the pnpm version is pinned in the root `package.json`. Run `pnpm install` from the root and `pnpm --filter <package> add <dep>` to add a dependency. Never npm or yarn, and never a `package-lock.json`. A new dependency with an install script needs an entry under `allowBuilds` in `pnpm-workspace.yaml`.

## Commands

- `pnpm dev`: the landing page at http://localhost:8787/day25/.
- `pnpm run deploy`: deploy the landing page as the `40for40` wrangler profile. CI does this on every push to `main`.
- Run wrangler as `pnpm --filter landing wrangler <args>`, never `npx wrangler`.

## CI and CD

`.github/workflows/ci.yml` runs on every PR and every push to `main`. PRs get a preview link in a comment once the Worker exists, which is after the first deploy. Pushes to `main` deploy the landing page. Deploys use the `CLOUDFLARE_API_TOKEN` organisation secret.

## The problem

Meetings run long and wander off topic, and nobody wants to be the one who drags everyone back. At Wieden+Kennedy, brainstorms had a safe word for this: pineapple. Anyone could say it when the room drifted, and nobody took it personally. Most teams don't have a pineapple, and the one person who might say it is too polite or too junior to do it.

## What we're building

Pineapple, a meeting wrangler for agencies (branding and creative studios) and their clients. You brief it on the meeting's purpose and desired outcome, it listens, and it lights up a pineapple when the room drifts off topic. The landing page is the product: someone should be able to open it on Monday and use it.

## From the brief and plan

From the "Day 25 - plan & brief" page on Superthread.

### The MVP

- **In person only, one language.** Open the site on an iPhone or iPad on the table and grant microphone access.
- **Brief it first.** Give it the purpose and desired outcome by voice or by pasting text. An agenda is optional. Outcomes matter more than the agenda.
- **Two activations:** listening, then goal set. Before the goal is locked in it's in "chaos mode".
- **Live speech to text,** chunked and sent to an AI check that answers pineapple or no pineapple. A few seconds of latency is fine.
- **On or off, like a fire alarm.** On track shows a quiet working cue (green, a waveform). Drift lights the pineapple, after a grace period so the speaker can recover. Too much chitchat counts as drift too.
- **Minimal UI:** one big button, the pineapple, and clear instructions that can collapse.
- **Stats are just the pineapple count** (14 yesterday, 13 today). No database, no login.
- **Never send transcripts anywhere.** Show the stats only.
- **Safety limits:** a time cap per meeting and a small budget, since transcription costs money and people will leave it on.

### Decided

- Agencies are the audience, for a sharper story and clearer branding.
- In-person meetings first. Remote, Zoom or a desktop widget (like Granola) is later.
- Simple beats clever: the pineapple is on or off.
- Leaning towards no manual pineapple button. If there is one, only the meeting creator controls it.
- Work split: one person on branding and landing page concepts from the brand guidelines, one on architecture and the live transcription flow. A plain big-button UI gets built first and the branded UI replaces it at an agreed time.
- About 25 transcripts a day are available, so evals exist from the start.

### Open questions

- Internal or client meetings? It works in both, but it changes the design.
- Should it play back its understanding of the brief before it starts?
- Can people say "pineapple" themselves, or is it AI only?
- What exactly counts as drift, and how do we tell whether the meeting has a goal and outcome? This is the main technical risk.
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
