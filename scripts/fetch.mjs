// Pulls the league's full history from Sleeper's public API into data/.
// Follows previous_league_id back to the first season, and looks for next
// season's league (same league renewed) through the configured user.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const API = 'https://api.sleeper.app/v1/';
const cfg = JSON.parse(await readFile(new URL('../config.json', import.meta.url)));

async function get(path, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(API + path);
      if (!r.ok) throw new Error(`${r.status} ${path}`);
      return await r.json();
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise(res => setTimeout(res, 1500 * i));
    }
  }
}

// 1. Find every season of the league.
const ids = [];
let id = cfg.leagueId;
while (id && id !== '0') {
  const l = await get('league/' + id);
  ids.unshift(id);
  id = l.previous_league_id;
}
// Renewals: a newer league whose previous_league_id is our latest one.
const user = await get('user/' + encodeURIComponent(cfg.sleeperUser));
for (;;) {
  const latest = await get('league/' + ids.at(-1));
  const next = await get(`user/${user.user_id}/leagues/nfl/${+latest.season + 1}`).catch(() => []);
  const renewed = (next || []).find(l => l.previous_league_id === ids.at(-1));
  if (!renewed) break;
  ids.push(renewed.league_id);
}

// 2. Pull each season.
const seasons = [];
const playerIds = new Set();
for (const lid of ids) {
  const l = await get('league/' + lid);
  const [users, rosters, wb, lb, drafts] = await Promise.all([
    get(`league/${lid}/users`), get(`league/${lid}/rosters`),
    get(`league/${lid}/winners_bracket`), get(`league/${lid}/losers_bracket`),
    get(`league/${lid}/drafts`),
  ]);
  const weeks = [];
  for (let w = 1; w <= 18; w++) {
    const m = await get(`league/${lid}/matchups/${w}`);
    if (!m || !m.length || !m.some(x => x.points)) continue;
    m.forEach(x => (x.starters || []).forEach(p => playerIds.add(p)));
    weeks.push({ week: w, m: m.map(x => ({ r: x.roster_id, mid: x.matchup_id, pts: x.points, st: x.starters, sp: x.starters_points })) });
  }
  const tx = [];
  for (let w = 1; w <= 18; w++) {
    const t = await get(`league/${lid}/transactions/${w}`);
    for (const x of (t || []).filter(x => x.status === 'complete')) {
      Object.keys(x.adds || {}).forEach(p => playerIds.add(p));
      tx.push({ w, type: x.type, rids: x.roster_ids, adds: x.adds, drops: x.drops,
        picks: (x.draft_picks || []).map(p => ({ season: p.season, round: p.round, to: p.owner_id })) });
    }
  }
  const picks = [];
  for (const d of drafts) {
    for (const p of await get(`draft/${d.draft_id}/picks`)) {
      playerIds.add(p.player_id);
      picks.push({ round: p.round, no: p.pick_no, rid: p.roster_id, pid: p.player_id,
        n: `${p.metadata.first_name || ''} ${p.metadata.last_name || ''}`.trim(), pos: p.metadata.position });
    }
  }
  seasons.push({
    id: lid, season: l.season, name: l.name, status: l.status,
    pws: l.settings.playoff_week_start, lastScored: l.settings.last_scored_leg || 0,
    scoring: { rec: l.scoring_settings.rec, pass_td: l.scoring_settings.pass_td },
    playoffTeams: l.settings.playoff_teams,
    users: users.map(u => ({ uid: u.user_id, name: u.display_name, team: (u.metadata?.team_name || '').trim() })),
    rosters: rosters.map(r => ({ rid: r.roster_id, owner: r.owner_id })),
    wb, lb, weeks, tx, picks,
  });
  console.log(`${l.season}: ${weeks.length} weeks, ${tx.length} transactions, final through week ${l.settings.last_scored_leg}`);
}

// 3. Player names for everyone who appears.
const all = await get('players/nfl');
const players = {};
for (const p of playerIds) {
  const x = all[p];
  players[p] = x ? { n: x.full_name || `${x.first_name || ''} ${x.last_name || ''}`.trim(), pos: x.position } : { n: p, pos: 'DEF' };
}

await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(new URL('../data/league.json', import.meta.url),
  JSON.stringify({ fetched: new Date().toISOString(), seasons, players }, null, 1) + '\n');
console.log(`Saved ${seasons.length} seasons and ${Object.keys(players).length} players.`);
