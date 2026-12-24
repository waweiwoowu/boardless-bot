// Tests for the CI planner (node --test .github/scripts/ci-plan.test.mjs). ci.yml runs them on every full run, which
// includes any change under .github/. They read the repository at HEAD (the workspace, .dockerignore, ci.yml).
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, it} from 'node:test';
import {
  OUTPUTS,
  TEST_INPUTS,
  WORKFLOW_PATHS,
  classify,
  decide,
  dockerignore,
  everything,
  outputs,
  readRepo,
  verifiedByPr,
  withDependents,
} from './ci-plan.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
process.chdir(root);
const repo = readRepo('HEAD');
const plan = (...files) => classify(files, repo);
const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');

describe('.dockerignore', () => {
  const out = repo.excluded;
  it('leaves out what the image never reads', () => {
    for (const f of [
      '.tasks/x/00_overview.md',
      '.github/workflows/ci.yml',
      'apps/bot/test/app.test.ts',
      'apps/ai/test/arena.test.ts',
      'packages/game-avalon/test/rules.test.ts',
      'apps/bot/test/transcripts/golden/avalon-5p.out',
      'art/avalon/roles/merlin/.gitkeep',
      'docs/role-art.md',
      'packages/engine/AGENTS.md',
      'apps/ai/AGENTS.md',
      'README.md',
      'scripts/deploy/image-tag.mjs',
      'docker-compose.yml',
      'docker-compose.staging.yml',
      '.env.production',
      '.env.ai.production',
      '.env.ai.staging.example',
      'data/boardless.db',
    ])
      assert.equal(out(f), true, f);
  });
  it('keeps what the image is built from', () => {
    for (const f of [
      'apps/bot/src/app/app.ts',
      'apps/bot/Dockerfile',
      'apps/bot/package.json',
      'apps/ai/src/index.ts',
      'apps/ai/Dockerfile',
      'apps/ai/package.json',
      'packages/engine/src/contract.ts',
      'packages/game-avalon/assets/manifest.json',
      'packages/wordgen/src/pairs.zh-TW.json',
      'package.json',
      'pnpm-lock.yaml',
      'tsconfig.base.json',
      '.prettierrc.json',
    ])
      assert.equal(out(f), false, f);
  });
  it('follows Docker’s rules: root-only patterns, **, a trailing /, and ! letting a path back in', () => {
    const m = dockerignore('# a comment\n\n*.db\ncache/\n**/tmp\n/docs/**/*.png\n*.md\n!KEEP.md\n');
    assert.equal(m('a.db'), true);
    assert.equal(m('x/a.db'), false);
    assert.equal(m('cache/deep/file'), true);
    assert.equal(m('x/cache/file'), false);
    assert.equal(m('a/b/tmp/c'), true);
    assert.equal(m('docs/a/b/c.png'), true);
    assert.equal(m('docs/c.png'), true);
    assert.equal(m('NOTES.md'), true);
    assert.equal(m('KEEP.md'), false);
  });
});

describe('what a changed file costs (05 §3.2)', () => {
  it('docs: nothing', () => {
    const p = plan(
      'README.md',
      'docs/games/avalon.md',
      '.tasks/x/01.md',
      'packages/engine/AGENTS.md',
    );
    assert.deepEqual(outputs(p), {
      ...outputs(p),
      full: 'false',
      node: 'false',
      tests: '',
      format: '',
      image: 'false',
    });
    assert.equal(p.reason, 'nothing to check');
  });
  it('the docs a test reads: the readers’ tests, no image', () => {
    for (const f of ['docs/role-art.md', 'art/README.md', 'art/werewolf/roles/witch/.gitkeep']) {
      const p = plan(f);
      assert.equal(p.full, false, f);
      assert.notEqual(p.tests, '', f);
      assert.equal(p.image, false, f);
    }
  });
  it('CI itself and the toolchain: everything', () => {
    for (const f of [
      '.github/workflows/ci.yml',
      '.github/scripts/image.sh',
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'tsconfig.base.json',
      '.nvmrc',
      '.npmrc',
    ])
      assert.equal(plan(f).full, true, f);
  });
  it('the formatter’s config: Prettier on every file', () => {
    for (const f of [
      '.prettierrc.json',
      '.prettierignore',
      '.gitignore',
      '.gitattributes',
      '.editorconfig',
    ]) {
      const p = plan(f);
      assert.equal(p.full, false, f);
      assert.equal(p.format, 'all', f);
      assert.equal(p.tests, '', f);
    }
  });
  it('how the images are built: the images', () => {
    assert.deepEqual(
      [
        'apps/bot/Dockerfile',
        'apps/ai/Dockerfile',
        '.dockerignore',
        'scripts/deploy/image-tag.mjs',
      ].map((f) => [f, plan(f).image, plan(f).tests]),
      [
        ['apps/bot/Dockerfile', true, ''],
        ['apps/ai/Dockerfile', true, ''],
        ['.dockerignore', true, ''],
        ['scripts/deploy/image-tag.mjs', true, ''],
      ],
    );
    assert.equal(plan('apps/ai/Dockerfile').reason, 'the images');
    assert.deepEqual(plan('scripts/deploy/image-tag.mjs').formatFiles, [
      'scripts/deploy/image-tag.mjs',
    ]);
  });
  it('a package’s source: tests, Prettier on the file, the images', () => {
    for (const f of ['apps/bot/src/app/app.ts', 'apps/ai/src/index.ts']) {
      const p = plan(f);
      assert.equal(p.full, false, f);
      assert.notEqual(p.tests, '', f);
      assert.deepEqual([p.format, p.formatFiles, p.image], ['files', [f], true], f);
    }
  });
  it('a package’s tests or its golden transcripts: tests, but not the images', () => {
    for (const f of [
      'apps/bot/test/app.test.ts',
      'apps/ai/test/arena.test.ts',
      'apps/bot/test/transcripts/golden/avalon-5p.out',
    ]) {
      const p = plan(f);
      assert.notEqual(p.tests, '', f);
      assert.equal(p.image, false, f);
    }
    assert.equal(
      plan('apps/bot/test/transcripts/golden/avalon-5p.out').format,
      '',
      'Prettier has no parser for .out',
    );
  });
  it('a deleted file: still planned, but not given to Prettier', () => {
    const p = classify(
      ['packages/engine/src/gone.ts'],
      repo,
      new Set(['packages/engine/src/gone.ts']),
    );
    assert.equal(p.image, true);
    assert.equal(p.format, '');
  });
  it('files no check reads: nothing; files only Prettier reads: Prettier on them', () => {
    assert.equal(
      plan(
        'scripts/dev/dev.bat',
        'scripts/deploy/docker-up.bat',
        'scripts/deploy/staging-up.bat',
        '.env.example',
        '.env.staging.example',
        '.env.ai.staging.example',
        '.env.ai.production.example',
      ).reason,
      'nothing to check',
    );
    const p = plan(
      'docker-compose.yml',
      'docker-compose.staging.yml',
      'scripts/check/env-check.mjs',
      '.claude/settings.json',
    );
    assert.deepEqual([p.full, p.tests, p.format, p.image], [false, '', 'files', false]);
    assert.deepEqual(p.formatFiles, [
      'docker-compose.yml',
      'docker-compose.staging.yml',
      'scripts/check/env-check.mjs',
      '.claude/settings.json',
    ]);
    assert.equal(plan('.claude/skills/analysis/SKILL.md').reason, 'nothing to check');
    assert.equal(plan('.claude/settings.json').guard, false);
  });
  it('the git guard (.claude/hooks/): its tests and Prettier on the files; nothing else', () => {
    const p = plan('.claude/hooks/git-guard.mjs', '.claude/hooks/git-guard.test.mjs');
    assert.deepEqual(
      [p.full, p.tests, p.format, p.image, p.guard],
      [false, '', 'files', false, true],
    );
    assert.deepEqual(p.formatFiles, [
      '.claude/hooks/git-guard.mjs',
      '.claude/hooks/git-guard.test.mjs',
    ]);
    assert.equal(outputs(p).node, 'true');
    assert.equal(p.reason, "Prettier on 2 file(s) · the git guard's tests");
    const gone = classify(
      ['.claude/hooks/git-guard.mjs'],
      repo,
      new Set(['.claude/hooks/git-guard.mjs']),
    );
    assert.deepEqual([gone.guard, gone.format, outputs(gone).node], [true, '', 'true']);
  });
  it('a package’s change doesn’t run the guard’s tests', () => {
    assert.equal(plan('apps/bot/src/app/app.ts').guard, false);
  });
  it('a typechecked script: the bot’s tests, so the build and the typecheck run; no image', () => {
    for (const f of ['scripts/dev/db-reset.ts', 'scripts/tsconfig.json']) {
      const p = plan(f);
      assert.deepEqual([p.full, p.tests, p.image], [false, 'bot', false], f);
      assert.deepEqual(p.formatFiles, [f], f);
    }
  });
  it('a file the planner doesn’t know: everything (it fails open)', () => {
    const p = plan('apps/bot/src/app/app.ts', 'somewhere/new.txt');
    assert.equal(p.full, true);
    assert.match(p.reason, /somewhere\/new\.txt is not a file the planner knows/);
  });
});

describe('failing open', () => {
  it('a manual run, an unknown event: everything', async () => {
    assert.equal((await decide({}, {GITHUB_EVENT_NAME: 'workflow_dispatch'})).full, true);
    assert.equal((await decide({}, {GITHUB_EVENT_NAME: 'schedule'})).full, true);
  });
  it('no diff: everything', async () => {
    assert.equal((await decide({base: 'HEAD', head: 'HEAD'}, {})).full, true);
  });
  it('a push with no commit before it: everything', async () => {
    assert.equal((await decide({}, {GITHUB_EVENT_NAME: 'push'})).full, true);
  });
  it('a git error or a crash: the script still answers, with everything', () => {
    const line = execFileSync(
      'node',
      ['.github/scripts/ci-plan.mjs', '--base', 'no-such-revision', '--json'],
      {
        encoding: 'utf8',
      },
    );
    const answer = JSON.parse(line);
    assert.equal(answer.full, 'true');
    assert.match(answer.reason, /^everything: the planner couldn't decide/);
  });
  it('everything means every check', () => {
    assert.deepEqual(outputs(everything('x')), {
      full: 'true',
      node: 'true',
      tests: 'all',
      filters: '',
      format: 'all',
      image: 'true',
      guard: 'true',
      reason: 'everything: x',
    });
  });
});

describe('the affected packages (05 §3.3)', () => {
  const tests = (...files) => [plan(...files).tests, plan(...files).filters];
  it('a package: its own tests and every dependent’s', () => {
    assert.deepEqual(tests('apps/bot/src/app/app.ts'), ['bot', '--filter bot']);
    // The AI service (0.2.0's N7): no package depends on it, as on the bot.
    assert.deepEqual(tests('apps/ai/src/index.ts'), ['ai', '--filter ai']);
    assert.deepEqual(tests('packages/wordgen/src/pick.ts'), [
      '@boardless/wordgen ai bot',
      '--filter @boardless/wordgen --filter ai --filter bot',
    ]);
    assert.deepEqual(
      tests('packages/game-spy/test/rules.test.ts')[0],
      '@boardless/game-spy ai bot',
    );
  });
  it('the engine: every package but wordgen and llm, which don’t use it; with llm, all, without filters', () => {
    assert.equal(
      tests('packages/engine/src/contract.ts')[0],
      '@boardless/ai-protocol @boardless/engine @boardless/game-avalon @boardless/game-spy @boardless/game-werewolf ai bot',
    );
    // The games test that a request hides what they hide, and the bot's architecture test its rule 6 (0.2.0's N6a).
    assert.equal(
      tests('packages/ai-protocol/src/observe.ts')[0],
      '@boardless/ai-protocol @boardless/game-avalon @boardless/game-spy @boardless/game-werewolf ai bot',
    );
    // llm's dependents are wordgen, the bot (0.2.0's N5) and the AI service (N7): with the engine's, every package.
    assert.equal(
      tests('packages/llm/src/failover.ts')[0],
      '@boardless/llm @boardless/wordgen ai bot',
    );
    assert.deepEqual(tests('packages/engine/src/contract.ts', 'packages/llm/src/failover.ts'), [
      'all',
      '',
    ]);
    assert.equal(
      tests('packages/game-avalon/src/rules.ts', 'packages/wordgen/src/x.ts')[0],
      '@boardless/game-avalon @boardless/wordgen ai bot',
    );
  });
  it('a registered test input: its readers and their dependents', () => {
    assert.deepEqual(tests('docs/role-art.md'), ['bot', '--filter bot']);
    assert.deepEqual(tests('art/avalon/roles/merlin/.gitkeep')[0], 'bot');
  });
  it('the dependents come from the manifests, through any depth', () => {
    const packages = [
      {name: 'a', deps: []},
      {name: 'b', deps: ['a']},
      {name: 'c', deps: ['b']},
      {name: 'd', deps: []},
    ];
    assert.deepEqual([...withDependents(['a'], packages)].sort(), ['a', 'b', 'c']);
    assert.deepEqual([...withDependents([], packages)], []);
  });
});

describe('the verified-tree skip (05 §4)', () => {
  const env = {GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't', GITHUB_EVENT_NAME: 'push'};
  const answer =
    (artifacts, status = 200) =>
    async () => ({
      ok: status === 200,
      status,
      json: async () => ({total_count: artifacts.length, artifacts}),
    });
  const marker = (head, repoId = 1, expired = false) => ({
    expired,
    workflow_run: {id: 42, repository_id: repoId, head_repository_id: head},
  });
  it('skips a merge whose tree a PR run of this repository recorded', async () => {
    assert.deepEqual(await verifiedByPr('abc', env, answer([marker(1)])), {
      verified: true,
      run: 42,
    });
    const plan = await decide({}, env, answer([marker(1)]));
    assert.match(plan.reason, /already passed verify on its PR \(run 42\): skipping$/);
    assert.equal(outputs(plan).node, 'false');
    assert.equal(plan.image, false);
    assert.equal(outputs(plan).guard, 'false');
  });
  it('checks when the marker came from a fork, has expired, or there is none', async () => {
    for (const artifacts of [[marker(2)], [marker(null)], [marker(1, 1, true)], []])
      assert.equal((await verifiedByPr('abc', env, answer(artifacts))).verified, false);
  });
  it('checks when the API answers an error, throws, or isn’t reachable', async () => {
    assert.equal((await verifiedByPr('abc', env, answer([marker(1)], 403))).verified, false);
    const thrown = async () => {
      throw new Error('network down');
    };
    assert.match((await verifiedByPr('abc', env, thrown)).why, /network down/);
    assert.equal(
      (await verifiedByPr('abc', {GITHUB_REPOSITORY: 'o/r'}, answer([marker(1)]))).verified,
      false,
    );
  });
  it('asks for the tree’s artifact by name, with the token', async () => {
    let asked;
    await verifiedByPr('f00', env, async (url, init) => {
      asked = {url, auth: init.headers.authorization};
      return {ok: true, status: 200, json: async () => ({artifacts: []})};
    });
    assert.deepEqual(asked, {
      url: 'https://api.github.com/repos/o/r/actions/artifacts?name=verified-tree-f00&per_page=20',
      auth: 'Bearer t',
    });
  });
  it('is asked only on a push: a PR run always checks', async () => {
    let calls = 0;
    const count = async () => {
      calls++;
      return {ok: true, status: 200, json: async () => ({artifacts: [marker(1)]})};
    };
    await decide({}, {...env, GITHUB_EVENT_NAME: 'workflow_dispatch'}, count);
    await decide({base: 'HEAD~1', head: 'HEAD'}, env, count);
    assert.equal(calls, 0);
  });
});

// image.sh only warns of it, and not for the owner's pull requests: `land check` runs these tests, not that script.
describe('the two Dockerfiles', () => {
  it('share their base and builder stages but for the comments, so the second build reuses the first’s layers', () => {
    const shared = (app) => {
      const lines = readFileSync(`apps/${app}/Dockerfile`, 'utf8').split('\n');
      const from = lines.findIndex((l) => l.endsWith(' AS base'));
      const to = lines.findIndex((l) => l.endsWith(' AS prod-deps'));
      assert.ok(from >= 0 && to > from, `apps/${app}/Dockerfile: no base stage before prod-deps`);
      return lines.slice(from, to).filter((l) => !l.startsWith('#'));
    };
    assert.deepEqual(shared('ai'), shared('bot'));
  });
});

describe('the workspace and ci.yml', () => {
  it('reads the packages and their workspace dependencies', () => {
    const byName = Object.fromEntries(repo.packages.map((p) => [p.name, p]));
    assert.equal(byName.bot.dir, 'apps/bot');
    assert.ok(byName.bot.deps.includes('@boardless/engine'));
    assert.equal(byName.ai.dir, 'apps/ai');
    assert.ok(byName.ai.deps.includes('@boardless/ai-protocol'));
    assert.deepEqual(byName['@boardless/engine'].deps, []);
    assert.ok(byName['@boardless/game-avalon'].deps.includes('@boardless/engine'));
  });
  it('registers test inputs read by packages that exist', () => {
    const names = new Set(repo.packages.map((p) => p.name));
    for (const input of TEST_INPUTS)
      for (const reader of input.readers) assert.ok(names.has(reader), reader);
  });
  it('filters docs exactly as WORKFLOW_PATHS, on both events', () => {
    const lists = [...workflow.matchAll(/^\s*paths:\s*(\[.*\])\s*$/gm)].map((m) =>
      JSON.parse(m[1].replace(/'/g, '"')),
    );
    assert.equal(lists.length, 2);
    for (const list of lists) assert.deepEqual(list, WORKFLOW_PATHS);
  });
  it('reads no plan output the planner doesn’t write', () => {
    const used = new Set([...workflow.matchAll(/steps\.plan\.outputs\.(\w+)/g)].map((m) => m[1]));
    for (const name of used) assert.ok(OUTPUTS.includes(name), name);
    assert.deepEqual(Object.keys(outputs(everything('x'))), OUTPUTS);
  });
  it('runs the git guard’s tests when the plan says so', () => {
    assert.match(
      workflow,
      /if: \$\{\{ !cancelled\(\) && steps\.plan\.outputs\.guard == 'true' \}\}\n\s+run: node --test \.claude\/hooks\/git-guard\.test\.mjs\n/,
    );
  });
  it('reads only steps it declares, each declared before it is read', () => {
    const lines = workflow.split('\n');
    const declaredAt = new Map();
    lines.forEach((line, i) => {
      const id = line.match(/^\s*(?:- )?id:\s*([\w-]+)\s*$/)?.[1];
      if (id) declaredAt.set(id, i);
    });
    lines.forEach((line, i) => {
      for (const [, id] of line.matchAll(/steps\.([\w-]+)\./g)) {
        assert.ok(declaredAt.has(id), `steps.${id} is read but never declared`);
        assert.ok(declaredAt.get(id) < i, `steps.${id} is read on line ${i + 1}, before its step`);
      }
    });
  });
});
