# League wiki

A deadpan mock encyclopedia for our Sleeper fantasy football league. It rebuilds itself from Sleeper's public API every Wednesday after waivers clear.

## How it updates

`.github/workflows/update.yml` runs every Wednesday at 09:15 UTC, on every push to `main`, and whenever you press **Run workflow** on the Actions tab. Each run:

1. `scripts/fetch.mjs` pulls every season of the league from Sleeper into `data/league.json`. It follows the league back to its first season, and picks up next year's league once it has been renewed in Sleeper.
2. `scripts/build.mjs` recalculates everything (standings, brackets, records, streaks, draft tables and the stat-based sentences) and writes `site/index.html`.
3. The new data snapshot is committed, so the git history keeps a week-by-week record, and the site is deployed to GitHub Pages.

Only games Sleeper has marked final are counted, so a run in the middle of a week never shows half-finished scores as results.

## What to edit

- `config.json`: the wiki's name (`wikiName`), the league (any season's Sleeper league ID) and the Sleeper user used to find renewed leagues.
- `content/lore.html`: the lore article.
- `content/main-intro.html`: an extra paragraph on the main page.
- `content/seasons/<year>.summary.html`: the opening line for that season on the main page.
- `content/seasons/<year>.html`: hand-written notes at the end of that season's article.

These files take a few placeholders: `{{league}}` (the league's current name), `{{cn}}` (a citation-needed tag), `{{season:2025}}` (a link to a season), `{{link:records|text}}` (a link to an article) and `{{teamnames}}` (the team-name table).

The league's name comes from Sleeper. Rename the league there and the next build uses the new name, and adds a name history to the main page.

## Running it yourself

Needs Node 20 or newer and no packages: `npm run fetch` then `npm run build`, then open `site/index.html`.

## First-time setup

In the repo's **Settings → Pages**, set **Source** to **GitHub Actions**.
