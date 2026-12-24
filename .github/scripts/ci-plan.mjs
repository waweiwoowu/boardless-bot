// The CI planner: what a run must check, from the files it changes. The first step of ci.yml's `verify` job; the
// design is in .tasks/analysis/20261102_ci-actions-minutes/05_target-design.md (§3).
//   node .github/scripts/ci-plan.mjs                             in CI: reads the event, writes $GITHUB_OUTPUT
//   node .github/scripts/ci-plan.mjs --base <rev> [--head <rev>]  a dry run: the plan for any two commits
//   ... --json                                                    the plan as one JSON line (the replay reads it)
// It fails open: a manual run, no diff, an unknown file, a git error or a crash all mean "check everything". No
// dependencies: it runs on the runner's own Node, before setup-node. Its tests: ci-plan.test.mjs (node --test).
// It plans other people's pull requests and manual runs. The owner's pull requests are checked in full on the owner's
// PC by `land check` (docs/development.md, CI), and nothing runs after a merge. So a push run's part below (decide's
// `push`, verifiedByPr) is unused since 2026-12-24, and nothing uploads the marker it looks for. It stays, so that the
// run after a merge can come back with a few lines in ci.yml: the push trigger, GH_TOKEN and `actions: read` for the
// plan, and the marker's upload.
import {execFileSync} from 'node:child_process';
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

/** ci.yml's `paths` filter: docs start no run, but the two docs a test reads (TEST_INPUTS). Its test compares. */
export const WORKFLOW_PATHS = ['**', '!**/*.md', '!.tasks/**', 'docs/role-art.md', 'art/**'];

/**
 * Files a test reads outside its own package, which no manifest can declare: a change to one runs its readers'
 * tests. A new test that reads another package's files, or anything outside its own package, is registered here
 * (AGENTS.md), or CI won't run it when only that file changes.
 */
export const TEST_INPUTS = [
  {
    pattern: /^art\//,
    readers: ['bot'],
    why: 'role-art.test.ts: the folders and their .gitkeep, README.md, CREDITS.md',
  },
  {
    pattern: /^docs\/role-art\.md$/,
    readers: ['bot'],
    why: 'role-art.test.ts: a row for every role id',
  },
];

/** The step outputs ci.yml reads (`steps.plan.outputs.<name>`): its test checks the workflow uses no other. */
export const OUTPUTS = ['full', 'node', 'tests', 'filters', 'format', 'image', 'guard', 'reason'];

// What a changed file costs (05 §3.2). The first rule that matches wins; a file no rule knows means everything.
// .nvmrc is CI's Node (and the image's, by the boot check); .npmrc tells pnpm to refuse an older one.
const TOOLCHAIN = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  '.nvmrc',
  '.npmrc',
]);
// Prettier 3 reads .gitignore as well as .prettierignore; .gitattributes decides the line endings it checks.
const FORMATTER = new Set([
  '.prettierrc.json',
  '.prettierignore',
  '.gitignore',
  '.gitattributes',
  '.editorconfig',
]);
// How the images are built: the build arguments come from image-tag.mjs, outside their context. `image` is both images,
// the bot's and the AI service's (0.2.0's N7): they share the context and the builder stage, which builds every package,
// so a file that changes one's build changes the other's but for apps/bot and apps/ai, and building the second after
// the first reuses the shared layers.
const IMAGE_BUILD = new Set([
  'apps/bot/Dockerfile',
  'apps/ai/Dockerfile',
  '.dockerignore',
  'scripts/deploy/image-tag.mjs',
]);
/** The files Prettier formats here. On a partial run it checks only these, among the changed files. */
const PRETTIER = /\.(?:[cm]?[jt]s|json5?|ya?ml)$/;
const isDoc = (f) => f.endsWith('.md') || f.startsWith('.tasks/');
/**
 * The typechecked scripts (scripts/tsconfig.json, which the root `typecheck` runs). The typecheck runs only beside a
 * build, which runs only with tests: they import the bot's source (db-reset.ts), so the bot's tests are theirs.
 */
const TYPECHECKED_SCRIPTS = /^scripts\/(?:.+\.ts|tsconfig\.json)$/;
const SCRIPTS_READER = 'bot';
/** No check reads them: the launchers (scripts/<purpose>/*.bat) and the env templates (.env.ai.staging.example too). */
const readByNothing = (f) =>
  /^scripts\/(?:[\w-]+\/)*[^/]+\.bat$/.test(f) || /^\.env(?:\.[\w-]+)*\.example$/.test(f);
/** The git guard and its tests (node --test, no install): a change runs them, and Prettier on the files. */
const isGuard = (f) => f.startsWith('.claude/hooks/');
/** Only Prettier reads them: the other scripts, the compose files, Claude Code's shared settings and skills. */
const formattedOnly = (f) =>
  f.startsWith('scripts/') || f.startsWith('.claude/') || /^docker-compose[^/]*\.ya?ml$/.test(f);

/**
 * A matcher for a .dockerignore: true when the build context leaves the path out. Docker's rules for the patterns
 * used: relative to the root, `**` any number of directories, `*` and `?` within one, a trailing `/` ignored, a
 * leading `!` letting a path back in, the last matching pattern deciding; a path is out when it or a directory above
 * it matches. The planner skips the image only for such paths, so the skip can't be wider than what the image leaves
 * out.
 */
export function dockerignore(text) {
  const rules = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const negate = line.startsWith('!');
    const glob = (negate ? line.slice(1) : line).replace(/^\/+/, '').replace(/\/+$/, '');
    if (!glob) continue;
    const source = glob
      .split(/(\*\*\/|\*\*|\*|\?)/)
      .map((part) => {
        if (part === '**/') return '(?:.*/)?';
        if (part === '**') return '.*';
        if (part === '*') return '[^/]*';
        if (part === '?') return '[^/]';
        return part.replace(/[.+^${}()|[\]\\]/g, '\\$&');
      })
      .join('');
    rules.push({negate, re: new RegExp(`^${source}$`)});
  }
  return (path) => {
    const parts = path.split('/');
    const prefixes = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    let out = false;
    for (const {negate, re} of rules) if (prefixes.some((p) => re.test(p))) out = !negate;
    return out;
  };
}

const gitArgs = (args) =>
  execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
const git = (...args) => gitArgs(args).trimEnd();
const gitOk = (...args) => {
  try {
    gitArgs(args);
    return true;
  } catch {
    return false;
  }
};
const show = (rev, path) => gitArgs(['show', `${rev}:${path}`]);

/** The workspace's packages (name, directory, workspace dependencies) and the .dockerignore, at a revision. */
export function readRepo(rev) {
  const globs = [
    ...show(rev, 'pnpm-workspace.yaml').matchAll(/^\s*-\s*['"]?([^'"\s#]+)['"]?\s*$/gm),
  ].map((m) => m[1]);
  const packages = [];
  for (const glob of globs) {
    const parent = glob.match(/^([\w.-]+)\/\*$/)?.[1];
    if (!parent) throw new Error(`pnpm-workspace.yaml: '${glob}' is not <directory>/*`);
    // A workspace directory may not exist yet (P0 listed packages/* before the first package): it holds none.
    if (!gitOk('cat-file', '-e', `${rev}:${parent}`)) continue;
    for (const child of git('ls-tree', '--name-only', '-d', `${rev}:${parent}`)
      .split('\n')
      .filter(Boolean)) {
      const dir = `${parent}/${child}`;
      if (!gitOk('cat-file', '-e', `${rev}:${dir}/package.json`)) continue;
      const manifest = JSON.parse(show(rev, `${dir}/package.json`));
      const deps = Object.entries({...manifest.dependencies, ...manifest.devDependencies})
        .filter(([, version]) => String(version).startsWith('workspace:'))
        .map(([name]) => name);
      packages.push({name: manifest.name, dir, deps});
    }
  }
  return {packages, excluded: dockerignore(show(rev, '.dockerignore'))};
}

/** `names` with every package that depends on one of them, directly or through another (the manifests' graph). */
export function withDependents(names, packages) {
  const out = new Set(names);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of packages)
      if (!out.has(p.name) && p.deps.some((d) => out.has(d))) {
        out.add(p.name);
        grew = true;
      }
  }
  return out;
}

/** A plan that checks everything, for `why`. */
export function everything(why) {
  return {
    full: true,
    reason: `everything: ${why}`,
    tests: 'all',
    filters: '',
    format: 'all',
    formatFiles: [],
    image: true,
    guard: true,
  };
}

/**
 * The plan for a change: `files` changed (deleted ones too: a deleted test input still runs its test), `deleted`
 * among them, in `repo` (readRepo of the new revision).
 */
export function classify(files, repo, deleted = new Set()) {
  const tests = new Set();
  const format = new Set();
  let formatAll = false;
  let image = false;
  let guard = false;
  const inImage = (f) => !repo.excluded(f);
  const formatted = (f) => {
    if (PRETTIER.test(f) && !deleted.has(f)) format.add(f);
  };
  for (const f of files) {
    const input = TEST_INPUTS.find((t) => t.pattern.test(f));
    if (input) {
      for (const reader of input.readers) tests.add(reader);
      continue;
    }
    if (isDoc(f)) continue;
    if (f.startsWith('.github/')) return everything(`${f} changed (how CI runs)`);
    if (TOOLCHAIN.has(f)) return everything(`${f} changed (every package's toolchain)`);
    if (FORMATTER.has(f)) {
      formatAll = true;
      if (inImage(f)) image = true;
      continue;
    }
    if (IMAGE_BUILD.has(f)) {
      image = true;
      formatted(f);
      continue;
    }
    const pkg = repo.packages.find((p) => f.startsWith(`${p.dir}/`));
    if (pkg) {
      tests.add(pkg.name);
      formatted(f);
      if (inImage(f)) image = true;
      continue;
    }
    if (readByNothing(f)) continue;
    if (TYPECHECKED_SCRIPTS.test(f)) {
      tests.add(SCRIPTS_READER);
      formatted(f);
      continue;
    }
    if (isGuard(f)) {
      guard = true;
      formatted(f);
      continue;
    }
    if (formattedOnly(f)) {
      formatted(f);
      continue;
    }
    return everything(`${f} is not a file the planner knows`);
  }
  // The tests of the packages changed, of the readers of a changed test input, and of every package that depends on
  // them: dependents see a package through its built src/, assets/ and package.json, so a change can break them. Build
  // and typecheck still cover every package (the workflow), for ~11 s.
  const affected = [...withDependents(tests, repo.packages)].sort();
  const all = repo.packages.every((p) => affected.includes(p.name));
  const plan = {
    full: false,
    tests: !affected.length ? '' : all ? 'all' : affected.join(' '),
    filters: !affected.length || all ? '' : affected.map((name) => `--filter ${name}`).join(' '),
    format: formatAll ? 'all' : format.size ? 'files' : '',
    formatFiles: formatAll ? [] : [...format],
    image,
    guard,
  };
  return {...plan, reason: describe(plan)};
}

function describe(plan) {
  const parts = [];
  if (plan.tests) parts.push(`tests: ${plan.tests}`);
  if (plan.format === 'all') parts.push('Prettier on every file');
  if (plan.format === 'files') parts.push(`Prettier on ${plan.formatFiles.length} file(s)`);
  if (plan.image) parts.push('the images');
  if (plan.guard) parts.push("the git guard's tests");
  return parts.length ? parts.join(' · ') : 'nothing to check';
}

/** The changed files between two revisions, renames as a deletion and an addition. */
export function changedFiles(base, head) {
  const list = (...extra) =>
    git('diff', '-z', '--name-only', '--no-renames', ...extra, base, head)
      .split('\0')
      .filter(Boolean);
  return {files: list(), deleted: new Set(list('--diff-filter=D'))};
}

/** The plan between two revisions. */
export function planBetween(base, head) {
  const {files, deleted} = changedFiles(base, head);
  if (!files.length) return {...everything(`no changed files between ${base} and ${head}`), files};
  return {...classify(files, readRepo(head), deleted), files};
}

/**
 * Whether a PR run of this repository verified `tree` (05 §4): the last steps of a PR run that passed uploaded an
 * artifact named verified-tree-<tree of its test merge> (until 2026-12-24: the top of this file). A merge whose tree
 * is the same repeats a result, so it checks nothing more. Only a marker that hasn't expired and came from this
 * repository, not a fork, counts; any error means no, and the run checks as usual.
 */
export async function verifiedByPr(tree, env, fetchImpl = globalThis.fetch) {
  const {
    GITHUB_API_URL: api = 'https://api.github.com',
    GITHUB_REPOSITORY: repo,
    GH_TOKEN: token,
  } = env;
  if (!repo || !token || typeof fetchImpl !== 'function')
    return {verified: false, why: 'no API access'};
  try {
    const res = await fetchImpl(
      `${api}/repos/${repo}/actions/artifacts?name=verified-tree-${tree}&per_page=20`,
      {
        headers: {authorization: `Bearer ${token}`, accept: 'application/vnd.github+json'},
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) return {verified: false, why: `the artifacts API answered ${res.status}`};
    const {artifacts = []} = await res.json();
    const ours = artifacts.filter(
      (a) =>
        !a.expired &&
        a.workflow_run?.head_repository_id != null &&
        a.workflow_run.head_repository_id === a.workflow_run.repository_id,
    );
    if (!ours.length) return {verified: false, why: 'no PR run of this repository recorded it'};
    return {verified: true, run: ours[0].workflow_run.id};
  } catch (err) {
    return {verified: false, why: `the lookup failed (${String(err?.message ?? err)})`};
  }
}

/** The plan for this run: from the arguments (a dry run), else from GitHub's event. */
export async function decide(args, env, fetchImpl = globalThis.fetch) {
  if (args.base) return planBetween(args.base, args.head ?? 'HEAD');
  const event = env.GITHUB_EVENT_NAME;
  const payload = env.GITHUB_EVENT_PATH
    ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
    : {};
  if (event === 'pull_request') {
    // HEAD is GitHub's test merge of the PR into its base (fetch-depth 2 brings both parents).
    if (!gitOk('rev-parse', '--verify', '-q', 'HEAD^2'))
      return everything('the checkout is not a test merge');
    return planBetween('HEAD^1', 'HEAD');
  }
  if (event === 'push') {
    const tree = git('rev-parse', 'HEAD^{tree}');
    const pr = await verifiedByPr(tree, env, fetchImpl);
    if (pr.verified) {
      const plan = {
        full: false,
        tests: '',
        filters: '',
        format: '',
        formatFiles: [],
        image: false,
        guard: false,
      };
      return {
        ...plan,
        reason: `tree ${tree} already passed verify on its PR (run ${pr.run}): skipping`,
      };
    }
    console.log(`Tree ${tree}: ${pr.why}; planning from the diff.`);
    const before = payload.before;
    if (!before || /^0+$/.test(before)) return everything('a push with no commit before it');
    if (!gitOk('cat-file', '-e', `${before}^{commit}`))
      git('fetch', '--no-tags', '--depth=1', 'origin', before);
    return planBetween(before, 'HEAD');
  }
  return everything(event === 'workflow_dispatch' ? 'a manual run' : `a ${event ?? 'local'} run`);
}

function parseArgs(argv) {
  const args = {json: argv.includes('--json')};
  for (const name of ['base', 'head']) {
    const at = argv.indexOf(`--${name}`);
    if (at >= 0) args[name] = argv[at + 1];
  }
  return args;
}

/** The step outputs for a plan. */
export function outputs(plan) {
  return {
    full: String(plan.full),
    node: String(plan.tests !== '' || plan.format !== '' || plan.guard),
    tests: plan.tests,
    filters: plan.filters,
    format: plan.format,
    image: String(plan.image),
    guard: String(plan.guard),
    reason: plan.reason,
  };
}

function report(plan, args, env) {
  const out = outputs(plan);
  if (args.json) {
    console.log(JSON.stringify({...out, formatFiles: plan.formatFiles, files: plan.files ?? []}));
    return;
  }
  console.log(`Plan: ${plan.reason}`);
  for (const [key, value] of Object.entries(out)) console.log(`  ${key}=${value}`);
  if (plan.files) {
    console.log(`${env.GITHUB_ACTIONS ? '::group::' : ''}Changed files (${plan.files.length})`);
    for (const f of plan.files) console.log(`  ${f}`);
    if (env.GITHUB_ACTIONS) console.log('::endgroup::');
  }
  if (env.GITHUB_OUTPUT)
    appendFileSync(
      env.GITHUB_OUTPUT,
      Object.entries(out)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(''),
    );
  if (env.RUNNER_TEMP)
    writeFileSync(
      join(env.RUNNER_TEMP, 'format-files.txt'),
      plan.formatFiles.map((f) => `${f}\n`).join(''),
    );
  if (env.GITHUB_STEP_SUMMARY) {
    const lines = [`### CI plan`, '', `**${plan.reason}**`, '', '| Output | Value |', '|---|---|'];
    for (const [key, value] of Object.entries(out))
      lines.push(`| \`${key}\` | ${value === '' ? '—' : `\`${value}\``} |`);
    if (plan.files?.length)
      lines.push(
        '',
        `<details><summary>${plan.files.length} changed file(s)</summary>`,
        '',
        ...plan.files.map((f) => `- \`${f}\``),
        '',
        '</details>',
      );
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let plan;
  try {
    plan = await decide(args, process.env);
  } catch (err) {
    plan = everything(
      `the planner couldn't decide (${String(err?.message ?? err).split('\n')[0]})`,
    );
  }
  report(plan, args, process.env);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
