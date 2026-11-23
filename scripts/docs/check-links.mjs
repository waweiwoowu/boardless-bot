// `pnpm docs:check`: the local check of the Markdown's links, anchors and cited headings (read only, no install).
// - Every relative link in a Markdown file of the working tree (tracked, or new and not ignored) reaches a file or
//   folder there with the exact case: Windows forgives a wrong case, GitHub and CI's Linux don't.
// - A `#fragment` into a Markdown file is one of its heading ids by GitHub's rules (github-slugger: lower case;
//   punctuation and symbols dropped, `§`, `&` and `/` included; letters of any script, digits, `_`, `-` and spaces
//   kept; spaces to `-`; a repeat gets -1, -2…), or an `<a id>` / `<a name>` in it.
// - History is listed, never failed: `.tasks/`, `CHANGELOG.md`'s released sections (its `[Unreleased]` is checked),
//   `docs/history.md`, `docs/release-notes/`. A link there may point at what has since moved, and is left as written.
// - The cited headings (CITED below) exist: other files and past folders cite them by name or by anchor, so a rename
//   would break a citation that no link check sees (the 20261120 analysis, 03 §3 and Q12).
// - A guide (`AGENTS.md`, `CLAUDE.md`) over CAP characters warns; it fails once CAP_FAILS is true (that folder's G6).
// Exit 1 on a failure. It prints how many files and links it read: a count that is too small means it read too little.
// Usage: pnpm docs:check  [--root <dir>]
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, posix, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const at = args.indexOf('--root');
const root =
  at >= 0 && args[at + 1]
    ? resolve(args[at + 1])
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The guides' size cap, in characters (code points): 20261120 Q7. */
const CAP = 30_000;
const CAP_FAILS = false;

/**
 * Headings other files cite by name or by an anchor in history, which the link check alone can't hold in place.
 * `bold` is a bold lead in a list rather than a heading. Rename one only with every citation of it.
 */
const CITED = [
  {
    file: 'AGENTS.md',
    text: 'Where we are',
    by: 'analysis folders by name; now a stub pointing at docs/status.md',
  },
  {
    file: 'AGENTS.md',
    text: 'Build / test / format',
    by: 'a past analysis folder (#build--test--format)',
  },
  {file: 'AGENTS.md', text: 'Git workflow', by: 'CLAUDE.md, CONTRIBUTING.md'},
  {
    file: 'AGENTS.md',
    text: 'What a session may do with git: the standing grant',
    by: '.claude/hooks/git-guard.mjs (every block names it), docs/development.md',
  },
  {file: 'AGENTS.md', text: 'Analysis folders', by: 'CONTRIBUTING.md'},
  {file: 'AGENTS.md', text: 'Things easy to get wrong', by: 'a past analysis folder'},
  {file: 'apps/bot/AGENTS.md', text: 'Layer map (after N3)', by: 'AGENTS.md (#layer-map-after-n3)'},
  {file: 'packages/engine/AGENTS.md', text: 'Look past the views', bold: true, by: 'AGENTS.md'},
];

const git = (...a) =>
  execFileSync('git', ['-C', root, ...a], {encoding: 'utf8', maxBuffer: 64 << 20});
const files = [
  ...new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0')),
].filter((f) => f && existsSync(resolve(root, f)));
const fileSet = new Set(files);
const dirs = new Set();
for (const f of files) {
  for (let d = posix.dirname(f); d !== '.'; d = posix.dirname(d)) dirs.add(d);
}

const isHistoryFile = (f) => /^(?:\.tasks\/|docs\/history\.md$|docs\/release-notes\/)/.test(f);

/** Lines outside fenced code blocks, with their 1-based numbers. */
function* prose(text) {
  let fence = null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(`{3,}|~{3,})/.exec(lines[i]);
    if (m) {
      if (!fence) fence = m[1][0];
      else if (m[1][0] === fence) fence = null;
      continue;
    }
    if (!fence) yield [i + 1, lines[i]];
  }
}

const read = (f) => readFileSync(resolve(root, f), 'utf8');
/** A heading's text as GitHub shows it: links to their text, HTML, code ticks and emphasis stars dropped. */
const headingText = (raw) =>
  raw
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*]/g, '')
    .trim();
const slug = (text) =>
  headingText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');

const headingCache = new Map();
/** {ids, texts}: a Markdown file's anchors and its headings' texts. */
function headings(file) {
  if (headingCache.has(file)) return headingCache.get(file);
  const ids = new Set();
  const texts = new Set();
  const seen = new Map();
  const text = read(file);
  for (const [, line] of prose(text)) {
    const m = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    texts.add(headingText(m[1]));
    const base = slug(m[1]);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    ids.add(n ? `${base}-${n}` : base);
  }
  for (const m of text.matchAll(/<a\s+(?:name|id)="([^"]+)"/g)) ids.add(m[1]);
  const out = {ids, texts};
  headingCache.set(file, out);
  return out;
}

const failures = [];
const history = [];
const mdFiles = files.filter((f) => f.endsWith('.md'));
let links = 0;
for (const f of mdFiles) {
  // CHANGELOG.md: [Unreleased] is current; every released section below it is history.
  let released = false;
  for (const [n, line] of prose(read(f))) {
    if (f === 'CHANGELOG.md' && /^## \[/.test(line)) released = !/^## \[Unreleased\]/i.test(line);
    const where = {f, line: n, history: isHistoryFile(f) || released};
    const clean = line.replace(/(`+)[^`]*?\1/g, '``'); // a link's target is never inside a code span
    for (const m of clean.matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g)) {
      const target = m[1];
      if (/^[a-z][a-z\d+.-]*:/i.test(target)) continue; // https:, mailto:, data:…
      links++;
      const hash = target.indexOf('#');
      const pathPart = hash < 0 ? target : target.slice(0, hash);
      const frag = hash < 0 ? '' : target.slice(hash + 1);
      let file = f;
      if (pathPart) {
        let rel;
        try {
          rel = decodeURIComponent(pathPart);
        } catch {
          rel = pathPart;
        }
        file = posix.normalize(posix.join(posix.dirname(f), rel)).replace(/\/$/, '');
        if (!fileSet.has(file) && !dirs.has(file)) {
          (where.history ? history : failures).push({
            ...where,
            target,
            why: 'no such file or folder (exact case)',
          });
          continue;
        }
      }
      if (frag && file.endsWith('.md') && fileSet.has(file)) {
        let id;
        try {
          id = decodeURIComponent(frag);
        } catch {
          id = frag;
        }
        if (!headings(file).ids.has(id))
          (where.history ? history : failures).push({...where, target, why: 'no such heading'});
      }
    }
  }
}

const cited = [];
for (const c of CITED) {
  if (!fileSet.has(c.file)) {
    cited.push({...c, why: 'the file is gone'});
    continue;
  }
  const found = c.bold
    ? read(c.file).includes(`**${c.text}**`)
    : headings(c.file).texts.has(c.text);
  if (!found) cited.push({...c, why: c.bold ? 'no such bold lead' : 'no such heading'});
}

const guides = files.filter((f) => /(?:^|\/)(?:AGENTS|CLAUDE)\.md$/.test(f));
const over = guides
  .map((g) => ({g, n: [...read(g)].length}))
  .filter(({n}) => n > CAP)
  .sort((a, b) => b.n - a.n);

const fmt = (b) => `  ${b.f}:${b.line}  ${b.target}  (${b.why})`;
console.log(
  `docs:check: ${links} relative links in ${mdFiles.length} Markdown files; ` +
    `${CITED.length} cited headings; ${guides.length} guides`,
);
console.log(`broken links: ${failures.length}`);
for (const b of failures) console.log(fmt(b));
console.log(`cited headings missing: ${cited.length}`);
for (const c of cited) console.log(`  ${c.file}: "${c.text}" (${c.why}; cited by ${c.by})`);
console.log(`guides over ${CAP.toLocaleString('en')} characters: ${over.length}`);
for (const {g, n} of over)
  console.log(
    `  ${g}: ${n.toLocaleString('en')}${CAP_FAILS ? '' : ' (a warning: CAP_FAILS is off)'}`,
  );
console.log(`history, listed and not failed: ${history.length}`);
for (const b of history) console.log(fmt(b));

const failed = failures.length + cited.length + (CAP_FAILS ? over.length : 0);
console.log(failed ? `docs:check failed: ${failed}` : 'docs:check passed');
process.exitCode = failed ? 1 : 0;
