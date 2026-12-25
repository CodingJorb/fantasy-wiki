// Sanity checks on the built site. Fails the run if anything looks broken,
// and prints a short summary as GitHub annotations.
import { readFile } from 'node:fs/promises';
const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
const { seasons } = JSON.parse(await readFile(new URL('../data/league.json', import.meta.url), 'utf8'));
const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
const bad = ['undefined', 'NaN', '[object', 'Infinity'].filter(w => text.includes(w));
const note = m => console.log(`::notice title=Wiki check::${m}`);
note(`${(html.length / 1024).toFixed(0)} KB, ${(html.match(/<article /g) || []).length} articles, seasons ${seasons.map(s => `${s.season} (final through week ${s.lastScored})`).join(', ')}`);
for (const id of ['main', 'records']) {
  const a = html.match(new RegExp(`<article id="a-${id}"[\\s\\S]*?</article>`))?.[0] || '';
  const t = a.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  note(`${id}: ${t.slice(0, 900)}`);
}
if (bad.length) { console.log(`::error title=Wiki check::Found ${bad.join(', ')} in the page text`); process.exit(1); }
