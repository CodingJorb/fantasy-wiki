// Builds site/index.html from data/league.json, config.json and content/.
// Every number on the site is recalculated here; hand-written text lives in content/.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = p => readFile(new URL(p, root), 'utf8');
const exists = p => access(new URL(p, root)).then(() => true, () => false);
const cfg = JSON.parse(await read('config.json'));
const { seasons: rawSeasons, players: P } = JSON.parse(await read('data/league.json'));
const css = await read('scripts/style.css');

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const f2 = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const f1 = n => Number(n).toFixed(1);
const pct = (w, g) => g ? (w / g).toFixed(3).replace(/^0/, '') : '.000';
const ord = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const ordWord = n => ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][n] || ord(n);
const numWord = n => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen'][n] ?? String(n);
const pn = id => P[id]?.n || id;
const ppos = id => P[id]?.pos || '';
const by = (k, dir = -1) => (a, b) => (a[k] - b[k]) * dir;
const L = (id, txt) => `<a href="#${id}">${txt}</a>`;
const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/New_York' });

/* ---------- per-season stats ---------- */
const seasons = rawSeasons.map(s => {
  const uname = {}, uteam = {};
  s.users.forEach(u => { uname[u.uid] = u.name; uteam[u.uid] = u.team; });
  const own = {}, team = {};
  s.rosters.forEach(r => { own[r.rid] = uname[r.owner] || `Team ${r.rid}`; team[own[r.rid]] = uteam[r.owner] || ''; });
  const isFinal = w => w <= s.lastScored;
  const maxR = Math.max(1, ...s.wb.map(m => m.r));
  const lastWeek = s.pws + maxR - 1;
  const pts = {};
  s.weeks.forEach(w => w.m.forEach(x => { pts[w.week + '-' + x.r] = x.pts; }));

  // games
  const rows = [];
  for (const w of s.weeks) {
    if (!isFinal(w.week) || w.week > lastWeek) continue;
    const g = {};
    w.m.forEach(x => { if (x.mid != null) (g[x.mid] ||= []).push(x); });
    for (const pair of Object.values(g)) {
      if (pair.length !== 2) continue;
      for (const [x, y] of [pair, [pair[1], pair[0]]]) {
        rows.push({ season: s.season, week: w.week, post: w.week >= s.pws, team: own[x.r], opp: own[y.r], pts: x.pts, opp_pts: y.pts, res: x.pts > y.pts ? 'W' : x.pts < y.pts ? 'L' : 'T' });
      }
    }
  }
  const reg = rows.filter(r => !r.post);
  const names = [...new Set(Object.values(own))];
  const t = Object.fromEntries(names.map(n => [n, { name: n, team: team[n], w: 0, l: 0, tie: 0, pf: 0, pa: 0, g: 0, aw: 0, al: 0, seq: '', hi: 0, lo: 0, luck: 0 }]));
  reg.sort((a, b) => a.week - b.week).forEach(r => {
    const x = t[r.team]; x.g++; x.pf += r.pts; x.pa += r.opp_pts; x.seq += r.res;
    if (r.res === 'W') x.w++; else if (r.res === 'L') x.l++; else x.tie++;
  });
  const regWeeks = [...new Set(reg.map(r => r.week))];
  for (const wk of regWeeks) {
    const g = reg.filter(r => r.week === wk).sort(by('pts'));
    t[g[0].team].hi++; t[g.at(-1).team].lo++;
    for (const r of g) {
      const beat = g.filter(o => o.team !== r.team && o.pts < r.pts).length;
      t[r.team].aw += beat; t[r.team].al += g.length - 1 - beat;
      t[r.team].luck += (r.res === 'W' ? 1 : 0) - beat / (g.length - 1);
    }
  }
  for (const x of Object.values(t)) {
    const run = c => { let best = 0, cur = 0, end = 0; [...x.seq].forEach((r, i) => { cur = r === c ? cur + 1 : 0; if (cur > best) { best = cur; end = i; } }); return { n: best, from: regWeeks[end - best + 1], to: regWeeks[end] }; };
    x.wRun = run('W'); x.lRun = run('L');
  }
  const standings = Object.values(t).sort((a, b) => b.w - a.w || b.pf - a.pf);

  // brackets
  const label = (m) => {
    const fromEnd = maxR - m.r;
    if (fromEnd === 0) return m.p === 1 ? 'Final' : m.p === 3 ? 'Third place' : m.p ? `${ord(m.p)} place` : 'Final round';
    return fromEnd === 1 ? 'Semifinal' : fromEnd === 2 ? 'Quarterfinal' : `Round ${m.r}`;
  };
  const games = (b, kind) => b.map(m => {
    const wk = s.pws + m.r - 1;
    const done = isFinal(wk) && m.w != null;
    const lbl = kind === 'lb' ? (m.r === maxR ? (m.p === 1 ? 'Consolation final' : 'Consolation game') : `Consolation round ${m.r}`) : label(m);
    return { kind, r: m.r, p: m.p, label: lbl, week: wk, done, a: own[m.t1] || 'TBD', b: own[m.t2] || 'TBD',
      as: pts[wk + '-' + m.t1], bs: pts[wk + '-' + m.t2], w: own[m.w], l: own[m.l] };
  });
  const wb = games(s.wb, 'wb'), lb = games(s.lb, 'lb');
  const fin = wb.find(g => g.label === 'Final'), third = wb.find(g => g.label === 'Third place');
  const toilet = lb.find(g => g.r === Math.max(...lb.map(x => x.r)) && g.p === 1);
  const champion = fin?.done ? fin.w : null;
  const place = {};
  if (fin?.done) { place[fin.w] = 'Champion'; place[fin.l] = 'Runner-up'; }
  if (third?.done) { place[third.w] = '3rd'; place[third.l] = '4th'; }
  // In the consolation bracket the loser advances, so "w" of its final is last place.
  const last = toilet?.done ? toilet.w : null;
  if (last) place[last] = 'Last';
  const poSet = new Set(wb.filter(g => g.r === 1 || !g.label.includes('place')).flatMap(g => [g.a, g.b]).filter(n => n !== 'TBD'));

  // players
  const stPts = {}, single = [];
  for (const w of s.weeks) {
    if (!isFinal(w.week) || w.week > lastWeek) continue;
    for (const x of w.m) (x.st || []).forEach((p, i) => {
      if (p === '0') return;
      const v = x.sp?.[i] || 0, k = own[x.r] + '|' + p;
      stPts[k] = (stPts[k] || 0) + v;
      single.push({ v, season: s.season, week: w.week, team: own[x.r], pid: p });
    });
  }
  const drafted = new Set(s.picks.map(p => p.pid));
  const stList = Object.entries(stPts).map(([k, v]) => ({ team: k.split('|')[0], pid: k.split('|')[1], v })).sort(by('v'));
  const pickups = stList.filter(x => !drafted.has(x.pid));
  const picks = s.picks.map(p => ({ ...p, team: own[p.rid], name: P[p.pid]?.n || p.n, pos: p.pos || ppos(p.pid), got: stPts[own[p.rid] + '|' + p.pid] || 0 })).sort(by('no', 1));
  const busts = picks.filter(p => p.round <= 2).sort(by('got', 1));

  // transactions
  const txCount = Object.fromEntries(names.map(n => [n, 0]));
  s.tx.forEach(x => x.rids.forEach(r => { if (own[r]) txCount[own[r]]++; }));
  const trades = s.tx.filter(x => x.type === 'trade').map(x => {
    const got = Object.fromEntries(x.rids.map(r => [r, []]));
    Object.entries(x.adds || {}).forEach(([p, r]) => got[r]?.push(pn(p)));
    x.picks.forEach(k => got[k.to]?.push(`${k.season} round ${k.round} pick`));
    return { week: x.w, parts: x.rids.map(r => ({ team: own[r], got: got[r] })) };
  });

  const complete = s.status === 'complete' || !!champion;
  return { ...s, own, team, names, rows, reg, standings, t, wb, lb, fin, third, toilet, champion, last, place, poSet,
    stList, single, pickups, picks, busts, txCount, trades, complete, maxR, lastWeek, regWeeks };
});

const first = seasons[0], cur = seasons.at(-1);
const league = esc(cur.name);
const wikiName = esc(cfg.wikiName);
const allRows = seasons.flatMap(s => s.rows);
const uniq = allRows.filter(r => r.team < r.opp);
function seasonOf(y) { return seasons.find(s => s.season === y); }
const gameLabel = r => {
  const s = seasonOf(r.season); if (!r.post) return `${r.season}, week ${r.week}`;
  const g = [...s.wb, ...s.lb].find(g => g.week === r.week && [g.a, g.b].includes(r.team));
  return `${r.season}, week ${r.week}${g ? ` (${g.kind === 'lb' ? 'consolation' : g.label.toLowerCase()})` : ''}`;
};
const S = y => L('s' + y, y + ' season');

/* ---------- all-time ---------- */
const at = {};
for (const s of seasons) for (const x of Object.values(s.t)) {
  const a = at[x.name] ||= { name: x.name, w: 0, l: 0, tie: 0, pf: 0, pa: 0, g: 0, aw: 0, al: 0, titles: 0, po: 0, lasts: 0, seasons: [] };
  a.w += x.w; a.l += x.l; a.tie += x.tie; a.pf += x.pf; a.pa += x.pa; a.g += x.g; a.aw += x.aw; a.al += x.al; a.seasons.push(s.season);
}
for (const s of seasons) {
  if (s.champion) at[s.champion].titles++;
  if (s.last) at[s.last].lasts++;
  s.poSet.forEach(n => at[n] && at[n].po++);
}
const current = new Set(cur.names);
const atList = Object.values(at).filter(a => a.g).sort((a, b) => b.w / b.g - a.w / a.g || b.pf - a.pf);
const champs = seasons.filter(s => s.champion);
const titleCount = {}; champs.forEach(s => titleCount[s.champion] = (titleCount[s.champion] || 0) + 1);
const mostTitles = Object.entries(titleCount).sort((a, b) => b[1] - a[1]);

// franchise successions (same roster slot, different manager)
const succ = [];
for (let i = 1; i < seasons.length; i++) {
  const a = seasons[i - 1], b = seasons[i];
  for (const r of b.rosters) if (a.own[r.rid] && a.own[r.rid] !== b.own[r.rid]) succ.push({ season: b.season, from: a.own[r.rid], to: b.own[r.rid], rid: r.rid });
}
const franchiseLine = x => seasons.filter(s => +s.season >= +x.season && s.own[x.rid] === x.to)
  .reduce((acc, s) => { const tt = s.t[x.to]; return tt ? { w: acc.w + tt.w, l: acc.l + tt.l } : acc; }, { w: 0, l: 0 });

/* ---------- html bits ---------- */
const cn = '<sup class="cn">[<a href="#lore">citation needed</a>]</sup>';
const num = c => typeof c === 'number' || /^[-+−]?[\d.,]+%?$/.test(String(c));
const tbl = (head, rows, cls = []) => `<div class="tw"><table class="w"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr class="${cls[i] || ''}">${r.map(c => `<td${num(c) ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const toc = items => `<div class="toc"><b>Contents</b><ol>${items.map(i => `<li>${i}</li>`).join('')}</ol></div>`;
const ib = (title, pic, cap, rows) => `<aside class="ib"><div class="t">${title}</div>${pic ? `<div class="pic">${pic}</div><div class="cap">${cap}</div>` : ''}<table>${rows.filter(Boolean).map(r => `<tr><th>${r[0]}</th><td>${r[1]}</td></tr>`).join('')}</table></aside>`;
const bk = g => {
  const show = v => v == null ? '—' : f2(v);
  const aw = g.done && g.w === g.a, bw = g.done && g.w === g.b;
  // consolation games are labelled by who scored more, not who "advanced"
  const hiA = g.done && g.as > g.bs, hiB = g.done && g.bs > g.as;
  const winA = g.kind === 'lb' ? hiA : aw, winB = g.kind === 'lb' ? hiB : bw;
  const tag = g.done ? '' : g.as || g.bs ? ' (in progress)' : '';
  return `<div><b>${esc(g.label)}${tag}</b><span class="${winA ? 'wn' : ''}">${esc(g.a)}<i class="score">${show(g.as)}</i></span><span class="${winB ? 'wn' : ''}">${esc(g.b)}<i class="score">${show(g.bs)}</i></span></div>`;
};
const crest = `<svg viewBox="0 0 100 100" role="img" aria-label="League crest"><circle cx="50" cy="50" r="47" fill="var(--soft)" stroke="var(--line)" stroke-width="2"/><g transform="rotate(-30 50 60)"><ellipse cx="50" cy="62" rx="26" ry="15" fill="#8a4b22"/><ellipse cx="50" cy="58" rx="22" ry="9" fill="#a35f30"/><path d="M38 62h24M44 57v10M50 57v10M56 57v10" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></g><path d="M30 34c-6-6 6-10 0-17M48 30c-6-6 6-10 0-17M66 34c-6-6 6-10 0-17" fill="none" stroke="var(--stink)" stroke-width="4" stroke-linecap="round"/></svg>`;
const trophy = c => `<svg viewBox="0 0 120 120" role="img" aria-label="Trophy"><ellipse cx="60" cy="108" rx="34" ry="6" fill="var(--line)"/><path d="M38 20h44v22c0 16-10 28-22 28S38 58 38 42z" fill="${c}"/><path d="M46 22h6v22c0 10 4 18 10 22-10-2-16-11-16-22z" fill="#fff" opacity=".35"/><path d="M38 28H24c0 14 8 22 16 22M82 28h14c0 14-8 22-16 22" fill="none" stroke="${c}" stroke-width="5"/><rect x="54" y="70" width="12" height="16" fill="${c}"/><rect x="40" y="86" width="40" height="16" rx="2" fill="#5b3a1e"/><rect x="46" y="90" width="28" height="8" fill="#d8c27a"/><path d="M48 14c-4-4 4-7 0-11M60 12c-4-4 4-7 0-11M72 14c-4-4 4-7 0-11" fill="none" stroke="var(--stink)" stroke-width="3" stroke-linecap="round"/></svg>`;
const trophyColors = ['#d4a52a', '#c9cfd6', '#c58a4a', '#9fb6c9', '#b48ad4'];
const inProgress = seasons.filter(s => !s.complete);
const foot = cats => `<div class="cat">Categories: ${cats.join(' | ')}</div><footer>This page was last edited on ${today}. Data from the Sleeper platform.${inProgress.length ? ` The ${inProgress.map(s => s.season).join(', ')} season is in progress; games are counted once Sleeper marks them final (currently through week ${cur.lastScored}).` : ''} Text is available under the terms of being in this league.</footer>`;
const fromLine = `<p class="from">From ${wikiName}, the ${league} encyclopedia</p>`;
const recStr = x => `${x.w}–${x.l}${x.tie ? '–' + x.tie : ''}`;
const teamI = (s, n) => s.team[n] ? ` (<i>${esc(s.team[n])}</i>)` : '';

// Hand-written content with placeholders.
async function content(path) {
  if (!(await exists(path))) return '';
  return (await read(path))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{cn\}\}/g, cn)
    .replace(/\{\{league\}\}/g, league)
    .replace(/\{\{season:(\d{4})\}\}/g, (_, y) => S(y))
    .replace(/\{\{link:([\w-]+)\|([^}]+)\}\}/g, (_, id, txt) => L(id, txt))
    .replace(/\{\{teamnames\}\}/g, () => tbl(['Manager', ...seasons.map(s => s.season)],
      [...new Set(seasons.flatMap(s => s.names))].map(n => [esc(n), ...seasons.map(s => s.team[n] !== undefined ? (s.team[n] ? esc(s.team[n]) : '(unnamed)') : '—')])));
}

/* ---------- season article ---------- */
async function seasonPage(s, idx) {
  const y = s.season;
  const league = esc(s.name);
  const notes = await content(`content/seasons/${y}.html`);
  const st = s.standings;
  const leader = st[0];
  const fin = s.fin;
  const prevTitles = n => champs.filter(c => +c.season < +y && c.champion === n).length;
  let lead;
  if (s.champion) {
    const n = prevTitles(s.champion);
    lead = `The <b>${y} ${league} season</b> was the ${ordWord(idx + 1)} season of the ${L('main', league)}. ${esc(s.champion)}${teamI(s, s.champion)} defeated ${esc(fin.l)}${teamI(s, fin.l)} ${f2(Math.max(fin.as, fin.bs))}–${f2(Math.min(fin.as, fin.bs))} to win ${n ? `a ${ordWord(n + 1)} championship` : idx === 0 ? 'the first championship' : 'the championship'}.`;
  } else if (fin && fin.a !== 'TBD') {
    lead = `The <b>${y} ${league} season</b> is the ${ordWord(idx + 1)} season of the ${L('main', league)}. The championship game, between ${esc(fin.a)} and ${esc(fin.b)}, ${fin.as || fin.bs ? 'is in progress' : 'has yet to be played'}.`;
  } else {
    lead = `The <b>${y} ${league} season</b> is the ${ordWord(idx + 1)} season of the ${L('main', league)}. ${esc(leader.name)}${teamI(s, leader.name)} leads at ${recStr(leader)}.`;
  }

  // regular season facts
  const facts = [];
  const best = st[0];
  facts.push(`${esc(best.name)} finished with the best record, ${recStr(best)}.`);
  const mostPF = [...st].sort(by('pf'))[0];
  if (mostPF.name !== best.name) facts.push(`${esc(mostPF.name)} scored the most points, ${f2(mostPF.pf)}.`);
  const runs = Object.values(s.t).filter(x => x.wRun.n >= 6).sort((a, b) => b.wRun.n - a.wRun.n);
  runs.slice(0, 2).forEach(x => facts.push(`${esc(x.name)} won ${numWord(x.wRun.n)} consecutive games${x.wRun.from ? ` from week ${x.wRun.from} to week ${x.wRun.to}` : ''}.`));
  Object.values(s.t).filter(x => x.w === 0 && x.g >= 5).forEach(x => facts.push(`${esc(x.name)} did not win a regular-season game, finishing 0–${x.l}.`));
  Object.values(s.t).filter(x => x.lRun.n >= 6 && x.w > 0).forEach(x => facts.push(`${esc(x.name)} lost ${numWord(x.lRun.n)} consecutive games${x.lRun.from ? ` from week ${x.lRun.from} to week ${x.lRun.to}` : ''}.`));
  const lucky = Object.values(s.t).sort(by('luck'))[0];
  if (lucky && lucky.luck >= 2) facts.push(`By the all-play measure, ${esc(lucky.name)} won about ${numWord(Math.round(lucky.luck))} more games than its scores alone would predict, the most of any team.`);
  const lows = Object.values(s.t).sort(by('lo'))[0];
  if (lows.lo >= 4) facts.push(`${esc(lows.name)} recorded the week's lowest score ${lows.lo === 1 ? 'once' : numWord(lows.lo) + ' times'}, more than any other manager.`);
  const hiG = [...s.reg].sort(by('pts'))[0], loG = [...s.reg].sort(by('pts', 1))[0];
  if (hiG) facts.push(`The season's highest score was ${f2(hiG.pts)}, by ${esc(hiG.team)} in week ${hiG.week}; the lowest was ${f2(loG.pts)}, by ${esc(loG.team)} in week ${loG.week}.`);
  if (s.complete || s.poSet.size) {
    const cutoff = Math.min(...[...s.poSet].map(n => s.t[n]?.w ?? 99));
    st.filter(x => !s.poSet.has(x.name) && x.w >= cutoff).forEach(x => facts.push(`${esc(x.name)} finished ${recStr(x)} but missed the playoffs on points.`));
  }
  const zero = s.names.filter(n => s.txCount[n] === 0);
  zero.forEach(n => facts.push(`${esc(n)} made no transactions of any kind during the season.`));

  const showPlace = s.complete;
  const standRows = st.map((x, i) => [String(i + 1), esc(x.name), s.team[x.name] ? esc(s.team[x.name]) : '(unnamed)', recStr(x), f2(x.pf), f2(x.pa), ...(showPlace ? [s.place[x.name] === 'Champion' ? '<b>Champion</b>' : s.place[x.name] || '—'] : [])]);
  const cls = st.map((x, i) => (s.place[x.name] === 'Champion' ? 'gold' : '') + (i === s.poSet.size && s.poSet.size ? ' cut' : ''));

  const draft = s.picks.filter(p => p.round === 1);
  const draftNote = (() => {
    const b = s.busts[0];
    return b && b.got < 80 ? `<p>${esc(b.team)}'s round ${b.round} pick, ${esc(b.name)} (#${b.no} overall), contributed ${f1(b.got)} starter points over the season.</p>` : '';
  })();

  const wbHtml = s.wb.length ? `<div class="bk">${s.wb.map(bk).join('')}</div>` : '';
  const lbHtml = s.lb.length ? `<div class="bk">${s.lb.map(bk).join('')}</div>` : '';
  const consol = s.last ? `<p>In the consolation bracket the loser of each game advances. ${esc(s.last)} lost the consolation final to ${esc(s.toilet.l)}, ${f2(Math.max(s.toilet.as, s.toilet.bs))}–${f2(Math.min(s.toilet.as, s.toilet.bs))}, and finished last.</p>` : s.toilet && s.toilet.a !== 'TBD' ? `<p>In the consolation bracket the loser of each game advances. The loser of the final between ${esc(s.toilet.a)} and ${esc(s.toilet.b)} will finish last.</p>` : '';

  const top3 = s.stList.slice(0, 3).map(x => `${esc(pn(x.pid))}, ${esc(x.team)}, ${f1(x.v)}`).join('; ');
  const pick = s.pickups[0];
  const sg = [...s.single].sort(by('v'))[0];
  const close = [...s.rows].filter(r => r.team < r.opp).sort((a, b) => Math.abs(a.pts - a.opp_pts) - Math.abs(b.pts - b.opp_pts))[0];
  const notable = [
    top3 && `<li><b>Season leaders (starter points):</b> ${top3}.</li>`,
    pick && `<li><b>Best addition:</b> ${esc(pn(pick.pid))}, ${esc(pick.team)}, ${f1(pick.v)} starter points.</li>`,
    sg && `<li><b>Best single game:</b> ${esc(pn(sg.pid))}, ${sg.v} points for ${esc(sg.team)} in week ${sg.week}.</li>`,
    close && `<li><b>Closest game:</b> ${esc(close.pts > close.opp_pts ? close.team : close.opp)} ${f2(Math.max(close.pts, close.opp_pts))}, ${esc(close.pts > close.opp_pts ? close.opp : close.team)} ${f2(Math.min(close.pts, close.opp_pts))} (week ${close.week}).</li>`,
    ...s.trades.map(tr => `<li><b>Trade (week ${tr.week}):</b> ${tr.parts.map(p => `${esc(p.team)} received ${esc(p.got.join(' and ') || 'nothing')}`).join('; ')}.</li>`),
  ].filter(Boolean).join('');

  const box = s.complete ? '' : `<div class="box">This article documents a <b>current sports event</b>. Information may change rapidly as the event progresses. Results are counted through week ${s.lastScored}.</div>`;
  const prev = seasons[idx - 1], next = seasons[idx + 1];
  const info = ib(`${y} ${league} season`, s.complete ? trophy(trophyColors[idx % trophyColors.length]) : null, 'Trophy (artist’s impression)', [
    ['Teams', String(s.names.length)],
    s.champion ? ['Champion', esc(s.champion)] : fin && fin.a !== 'TBD' ? ['Finalists', `${esc(fin.a)} and ${esc(fin.b)}`] : ['Leader', `${esc(leader.name)} (${recStr(leader)})`],
    s.champion && ['Runner-up', esc(fin.l)],
    ['Best record', `${esc(best.name)} (${recStr(best)})`],
    ['Most points', `${esc(mostPF.name)} (${f2(mostPF.pf)})`],
    s.stList[0] && ['Top scorer', `${esc(pn(s.stList[0].pid))} (${f1(s.stList[0].v)})`],
    draft[0] && ['1st overall pick', esc(draft[0].name)],
    s.last && ['Last place', esc(s.last)],
    prev && ['Previous', S(prev.season)],
    next && ['Next', S(next.season)],
  ]);

  const sections = ['Draft', 'Regular season', s.wb.length && 'Playoffs', s.lb.length && 'Consolation bracket', 'Notable performances', notes && 'Notes'].filter(Boolean);
  return `<h1>${y} ${league} season</h1>${fromLine}${box}${info}
<p>${lead}</p>${toc(sections)}
<h2>Draft</h2>${tbl(['Pick', 'Manager', 'Player'], draft.map(p => [String(p.no), esc(p.team), `${esc(p.name)}${p.pos ? ` (${esc(p.pos)})` : ''}`]))}${draftNote}
<h2>Regular season</h2><p>${facts.join(' ')}</p>
${tbl(['#', 'Manager', 'Team name', 'W–L', 'PF', 'PA', ...(showPlace ? ['Finish'] : [])], standRows, cls)}
${s.wb.length ? `<h2>Playoffs</h2>${wbHtml}` : ''}
${s.lb.length ? `<h2>Consolation bracket</h2>${consol}${lbHtml}` : ''}
<h2>Notable performances</h2><ul class="rl">${notable}</ul>
${notes ? `<h2>Notes</h2>${notes}` : ''}
${foot([`${y} in fantasy football`, `${league} seasons`])}`;
}

/* ---------- main article ---------- */
async function mainPage() {
  const nComplete = seasons.filter(s => s.complete).length;
  const names = [...new Set(seasons.map(s => s.name))];
  const fmt = first.scoring.rec === 1 ? 'PPR' : first.scoring.rec === 0.5 ? 'half-PPR' : 'standard-scoring';
  const titleLine = (() => {
    if (!champs.length) return 'No champion has yet been crowned.';
    if (champs.length === 1) return `Its only champion to date is <b>${esc(champs[0].champion)}</b>.`;
    const [topName, topN] = mostTitles[0];
    if (topN === champs.length) return `${numWord(champs.length)[0].toUpperCase() + numWord(champs.length).slice(1)} of its completed seasons have been won by <b>${esc(topName)}</b>.`;
    return `Its champions have been ${champs.map(c => `${esc(c.champion)} (${c.season})`).join(', ')}.`;
  })();
  const history = await Promise.all(seasons.map(async s => {
    const extra = await content(`content/seasons/${s.season}.summary.html`);
    let auto;
    if (s.champion) auto = `${esc(s.champion)} won the championship, defeating ${esc(s.fin.l)} ${f2(Math.max(s.fin.as, s.fin.bs))}–${f2(Math.min(s.fin.as, s.fin.bs))}.${s.last ? ` ${esc(s.last)} finished last.` : ''}`;
    else auto = `The season is in progress. ${esc(s.standings[0].name)} finished the regular season at ${recStr(s.standings[0])}.`;
    return `<h3>${S(s.season)}</h3><p>${extra ? extra.trim() + ' ' : ''}${auto}</p>`;
  }));
  const nameHistory = names.length > 1 ? `<h2>Name history</h2><p>${seasons.map((s, i) => (i === 0 || s.name !== seasons[i - 1].name) ? `From ${s.season} the league was known as the <b>${esc(s.name)}</b>.` : '').filter(Boolean).join(' ')} The current name was adopted following a committee process.${cn}</p>` : '';
  const champRows = seasons.map(s => s.champion
    ? [L('s' + s.season, s.season), `<b>${esc(s.champion)}</b>`, esc(s.team[s.champion] || ''), `${f2(Math.max(s.fin.as, s.fin.bs))}–${f2(Math.min(s.fin.as, s.fin.bs))}`, esc(s.fin.l), s.third?.done ? esc(s.third.w) : '—', s.last ? esc(s.last) : '—']
    : [L('s' + s.season, s.season), '<i>In progress</i>', '—', '—', '—', '—', '—']);
  const games = uniq.length, points = allRows.reduce((a, r) => a + r.pts, 0);
  const trades = seasons.reduce((a, s) => a + s.trades.length, 0);
  const memb = succ.map(x => { const r = franchiseLine(x); return `<li><b>${esc(x.from)}</b> was succeeded by <b>${esc(x.to)}</b> in ${x.season}. ${esc(x.to)} is ${r.w}–${r.l} in the regular season since.</li>`; }).join('');
  return `<h1>${league}</h1>${fromLine}
<p class="hat">This article is about the fantasy football league. For other uses, consult a physician.</p>
${ib(league, crest, 'Official crest (unofficial)', [
    ['Sport', 'Fantasy football'], ['Founded', first.season], ['Platform', 'Sleeper'], ['No. of teams', String(cur.names.length)],
    ['Format', `${fmt} redraft`], ['Regular season', `${cur.pws - 1} weeks`], ['Playoffs', `${cur.playoffTeams} teams, weeks ${cur.pws}–${cur.lastWeek}`],
    mostTitles[0] && ['Most titles', `${esc(mostTitles[0][0])} (${mostTitles[0][1]})`],
    champs.length && ['Current champion', `${esc(champs.at(-1).champion)} (${champs.at(-1).season})`],
    ['Games played', games.toLocaleString('en-US')], ['Points scored', Math.round(points).toLocaleString('en-US')], ['Trades', `${trades} (all-time)`]])}
<p>The <b>${league}</b> is a ${numWord(cur.names.length)}-team, ${fmt} redraft fantasy football league contested on the Sleeper platform. Founded in ${first.season}, it has completed ${numWord(nComplete)} season${nComplete === 1 ? '' : 's'}. ${titleLine} The origin of the league's name has not been documented.${cn}</p>
${await content('content/main-intro.html')}
${toc(['History', names.length > 1 && 'Name history', 'Format', 'Champions', 'All-time standings', succ.length && 'Membership', 'See also'].filter(Boolean))}
<h2>History</h2>${history.join('')}
${nameHistory}
<h2>Format</h2><p>Teams score ${first.scoring.rec || 'no'} point${first.scoring.rec === 1 ? '' : 's'} per reception and ${first.scoring.pass_td} points per passing touchdown. Each season has a ${cur.pws - 1}-week regular season followed by a ${cur.playoffTeams}-team playoff over weeks ${cur.pws} to ${cur.lastWeek}. The remaining teams enter a consolation bracket in which the losers advance; the loser of its final finishes last. Rosters are dissolved and re-drafted each year.</p>
<h2>Champions</h2>${tbl(['Season', 'Champion', 'Team name', 'Score', 'Runner-up', 'Third place', 'Last place'], champRows)}
<h2>All-time standings</h2><p>Regular-season games only. The all-play percentage is the share of games a team would have won had it played every other team every week, and is used by statisticians to determine who has merely been lucky.</p>
${tbl(['Manager', 'W', 'L', 'Pct', 'PF/game', 'PA/game', 'All-play', 'Playoffs', 'Titles'], atList.map(a => [esc(a.name) + (current.has(a.name) ? '' : ' †'), a.w, a.l, pct(a.w, a.g), f1(a.pf / a.g), f1(a.pa / a.g), pct(a.aw, a.aw + a.al), a.po, a.titles]), atList.map((a, i) => i === 0 ? 'gold' : ''))}
<p style="font-size:13px;color:var(--mute)">† Former member.</p>
${succ.length ? `<h2>Membership</h2><ul class="rl">${memb}</ul>` : ''}
<h2>See also</h2><ul class="rl"><li>${seasons.map(s => S(s.season)).join(' · ')}</li><li>${L('records', `${league} records`)}</li><li>${L('lore', `${league} lore`)}</li></ul>
${foot(['Fantasy football leagues', `Sports leagues established in ${first.season}`, 'Smells'])}`;
}

/* ---------- records article ---------- */
function recordsPage() {
  const top = [...allRows].sort(by('pts')).slice(0, 10);
  const low = [...allRows].sort(by('pts', 1)).slice(0, 10);
  const margin = r => Math.abs(r.pts - r.opp_pts);
  const W = r => r.pts >= r.opp_pts ? r : { ...r, team: r.opp, opp: r.team, pts: r.opp_pts, opp_pts: r.pts };
  const blow = [...uniq].sort((a, b) => margin(b) - margin(a)).slice(0, 6).map(W);
  const close = [...uniq].sort((a, b) => margin(a) - margin(b)).slice(0, 6).map(W);
  const heart = allRows.filter(r => r.res === 'L').sort(by('pts')).slice(0, 5);
  const larc = allRows.filter(r => r.res === 'W').sort(by('pts', 1)).slice(0, 5);
  const freq = (arr, key, min) => { const c = {}; arr.forEach(r => c[r[key]] = (c[r[key]] || 0) + 1); return Object.entries(c).filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1])[0]; };
  const lowNote = freq(low, 'team', 3), closeNote = freq(close, 'team', 3);
  const singles = seasons.flatMap(s => s.single).sort(by('v')).slice(0, 8);
  const singleNote = freq(singles, 'team', 3);
  const seasonTop = seasons.flatMap(s => s.stList.slice(0, 6).map(x => ({ ...x, season: s.season }))).sort(by('v')).slice(0, 6);
  const allT = seasons.flatMap(s => Object.values(s.t).filter(x => x.g).map(x => ({ ...x, season: s.season, done: s.complete })));
  const done = allT.filter(x => x.done);
  const rec = (arr, f, dir) => [...arr].sort((a, b) => (f(a) - f(b)) * dir)[0];
  const lastPlaces = Object.entries(seasons.reduce((c, s) => (s.last && (c[s.last] = (c[s.last] || 0) + 1), c), {})).sort((a, b) => b[1] - a[1])[0];
  const R = [
    ['Best record', x => x.w / x.g, -1, x => recStr(x)],
    ['Worst record', x => x.w / x.g, 1, x => recStr(x)],
    ['Most points for', x => x.pf, -1, x => f2(x.pf)],
    ['Fewest points for', x => x.pf, 1, x => f2(x.pf)],
    ['Fewest points against', x => x.pa, 1, x => f2(x.pa)],
    ['Longest winning streak', x => x.wRun.n, -1, x => String(x.wRun.n)],
    ['Longest losing streak', x => x.lRun.n, -1, x => String(x.lRun.n)],
    ['Most weekly high scores', x => x.hi, -1, x => String(x.hi)],
    ['Most weekly low scores', x => x.lo, -1, x => String(x.lo)],
  ].map(([label, f, dir, show]) => { const x = rec(done, f, dir); return x ? [label, show(x), esc(x.name), x.season] : null; }).filter(Boolean);
  if (lastPlaces && lastPlaces[1] > 1) R.push(['Most last-place finishes', String(lastPlaces[1]), esc(lastPlaces[0]), '—']);
  const txNames = [...new Set(seasons.flatMap(s => s.names))].map(n => ({ n, per: seasons.map(s => s.txCount[n]), tot: seasons.reduce((a, s) => a + (s.txCount[n] || 0), 0) })).sort(by('tot'));
  const tradeCount = seasons.reduce((a, s) => a + s.trades.length, 0);
  return `<h1>List of ${league} records</h1>${fromLine}
<p>This is a list of records set in the ${L('main', league)}. Playoff and consolation games are included unless noted. Season records count completed seasons only.</p>
${toc(['Team scoring', 'Margins', 'Misfortune', 'Season records', 'Player performances', 'Transactions'])}
<h2>Team scoring</h2><h3>Highest scores</h3>${tbl(['#', 'Points', 'Manager', 'Game'], top.map((r, i) => [String(i + 1), f2(r.pts), esc(r.team), gameLabel(r)]), ['gold'])}
<h3>Lowest scores</h3>${tbl(['#', 'Points', 'Manager', 'Game'], low.map((r, i) => [String(i + 1), f2(r.pts), esc(r.team), gameLabel(r)]))}
${lowNote ? `<p>${esc(lowNote[0])} holds ${numWord(lowNote[1])} of the ten lowest scores in league history.</p>` : ''}
<h2>Margins</h2><h3>Largest margins of victory</h3>${tbl(['Margin', 'Winner', 'Loser', 'Game'], blow.map(r => [f2(margin(r)), `${esc(r.team)} ${f2(r.pts)}`, `${esc(r.opp)} ${f2(r.opp_pts)}`, gameLabel(r)]))}
<h3>Narrowest margins of victory</h3>${tbl(['Margin', 'Winner', 'Loser', 'Game'], close.map(r => [f2(margin(r)), `${esc(r.team)} ${f2(r.pts)}`, `${esc(r.opp)} ${f2(r.opp_pts)}`, gameLabel(r)]))}
${closeNote ? `<p>${esc(closeNote[0])} has won ${numWord(closeNote[1])} of the six closest games in league history.</p>` : ''}
<h2>Misfortune</h2><h3>Highest scores in a loss</h3>${tbl(['Points', 'Loser', 'Winner', 'Game'], heart.map(r => [f2(r.pts), esc(r.team), `${esc(r.opp)} ${f2(r.opp_pts)}`, gameLabel(r)]))}
<h3>Lowest scores in a win</h3>${tbl(['Points', 'Winner', 'Loser', 'Game'], larc.map(r => [f2(r.pts), esc(r.team), `${esc(r.opp)} ${f2(r.opp_pts)}`, gameLabel(r)]))}
<h2>Season records</h2>${tbl(['Record', 'Value', 'Manager', 'Season'], R)}
<h2>Player performances</h2><h3>Highest-scoring starters, single game</h3>${tbl(['Points', 'Player', 'Manager', 'Game'], singles.map(x => [String(x.v), `${esc(pn(x.pid))}${ppos(x.pid) ? ` (${esc(ppos(x.pid))})` : ''}`, esc(x.team), `${x.season}, week ${x.week}`]))}
${singleNote ? `<p>${esc(singleNote[0])} started ${numWord(singleNote[1])} of the eight best single-game performances in league history.</p>` : ''}
<h3>Highest-scoring starters, single season</h3>${tbl(['Points', 'Player', 'Manager', 'Season'], seasonTop.map(x => [f1(x.v), esc(pn(x.pid)), esc(x.team), x.season]))}
<h2>Transactions</h2>${tbl(['Manager', ...seasons.map(s => s.season), 'Total'], txNames.map(x => [esc(x.n), ...x.per.map(v => v ?? '—'), x.tot]))}
<p>Includes waiver claims, free-agent signings and trades. ${tradeCount === 1 ? 'Only one trade has been completed in league history.' : `${numWord(tradeCount)[0].toUpperCase() + numWord(tradeCount).slice(1)} trades have been completed in league history.`}</p>
${foot([league, 'Sports records and statistics', 'Lists of embarrassments'])}`;
}

/* ---------- assemble ---------- */
const pages = [['main', 'Main page', await mainPage()]];
for (const [i, s] of seasons.entries()) pages.push(['s' + s.season, `${s.season} season`, await seasonPage(s, i)]);
pages.push(['records', 'Records', recordsPage()]);
pages.push(['lore', 'Lore', `<h1>${league} lore</h1>${fromLine}${await content('content/lore.html')}${foot([league, 'Folklore', 'Unsolved mysteries'])}`]);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${wikiName}</title>
<meta name="description" content="${wikiName}, the ${league} encyclopedia: league history, seasons, records and lore.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Crimson+Pro:wght@400;600&display=swap" rel="stylesheet">
<style>
${css}
article[hidden]{display:none}
</style>
</head>
<body>
<header>
  <a class="logo" href="#main" aria-label="${wikiName} main page">
    ${crest.replace('role="img" aria-label="League crest"', 'aria-hidden="true"')}
    <span class="wm">${wikiName}<small>The ${league} encyclopedia</small></span>
  </a>
</header>
<div class="wrap">
  <nav id="nav" aria-label="Articles"><h4>Articles</h4>${pages.map(([id, t]) => `<a href="#${id}" data-id="${id}">${esc(t)}</a>`).join('')}<p>${wikiName} is maintained by nobody and is accurate to the best of the league's knowledge.</p></nav>
  <main>
${pages.map(([id, t, body]) => `<article id="a-${id}" data-title="${esc(t)}" hidden><div class="tabs"><span class="on">Article</span><span>Talk</span><span class="r">Read · Edit · View history</span></div>${body}</article>`).join('\n')}
  </main>
</div>
<script>
{
  const go = () => {
    let id = location.hash.slice(1);
    if (!document.getElementById('a-' + id)) id = 'main';
    document.querySelectorAll('article').forEach(a => { a.hidden = a.id !== 'a-' + id; });
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.id === id));
    const t = document.getElementById('a-' + id).dataset.title;
    document.title = id === 'main' ? ${JSON.stringify(cfg.wikiName)} : t + ' · ' + ${JSON.stringify(cfg.wikiName)};
    window.scrollTo(0, 0);
  };
  addEventListener('hashchange', go); go();
}
</script>
</body>
</html>
`;
await mkdir(new URL('site/', root), { recursive: true });
await writeFile(new URL('site/index.html', root), html);
console.log(`Built site/index.html (${(html.length / 1024).toFixed(0)} KB, ${pages.length} articles, data final through ${cur.season} week ${cur.lastScored}).`);
