// Tests for the git guard (node --test .claude/hooks/git-guard.test.mjs). The branch, the tags and the remote are
// stubbed, so they run anywhere, CI's Linux included; the last ones run the hook as Claude Code does, as a process.
// The cases are 05 section 8's (.tasks/analysis/20261120_agent-guides-and-git-grant/05_target.md), in both shells.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, it} from 'node:test';
import {UNKNOWN, judge, main, programName, resolveDir, splitCommand} from './git-guard.mjs';

const guard = fileURLToPath(new URL('./git-guard.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../..', import.meta.url));

/** git as the tests want it: `branch` a name or a function of the folder; tags are v-numbers; nothing pushed. */
const stub = (branch, extra = {}) => ({
  branch: typeof branch === 'function' ? branch : () => branch,
  isTag: (_dir, name) => /^v\d/.test(name),
  pushed: () => false,
  pushTarget: () => null,
  ...extra,
});
const run = (command, {on = 'main', shell = 'bash', git} = {}) =>
  judge(command, {shell, cwd, git: git ?? stub(on)});
const SHELLS = ['bash', 'powershell'];

function expectBlocked(commands, opts = {}) {
  for (const shell of opts.shells ?? SHELLS)
    for (const command of commands)
      assert.equal(
        run(command, {...opts, shell}).block,
        true,
        `${shell}: ${command} should be blocked`,
      );
}
function expectAllowed(commands, opts = {}) {
  for (const shell of opts.shells ?? SHELLS)
    for (const command of commands) {
      const verdict = run(command, {...opts, shell});
      assert.equal(verdict.block, false, `${shell}: ${command} was blocked: ${verdict.reason}`);
    }
}

describe('blocked on main (05 §8)', () => {
  const onMain = [
    'git commit -m x',
    'git commit -nm x',
    'git merge feat/login',
    'git push',
    'git push origin HEAD',
    'git pull',
    'git pull --rebase',
    // A compound is judged whole, before any of it runs: switch in one command, commit in the next.
    'git switch -c x; git commit -m y',
  ];
  it('in both shells', () => expectBlocked(onMain));
  it('and on a branch, only what skips the hooks or follows a switch', () => {
    expectAllowed(
      ['git commit -m x', 'git merge feat/login', 'git push', 'git push origin HEAD', 'git pull'],
      {
        on: 'feat/login',
      },
    );
    expectBlocked(
      ['git commit -nm x', 'git switch -c x; git commit -m y', 'git checkout x && git push'],
      {
        on: 'feat/login',
      },
    );
  });
  it('also a rebase, cherry-pick, revert or am, and a pull of another branch', () =>
    expectBlocked([
      'git rebase origin/main',
      'git cherry-pick abc123',
      'git revert HEAD',
      'git am patch.mbox',
      'git pull --ff-only origin feat/x',
      'git pull --ff-only --rebase origin main',
    ]));
  it('says why, and what to do', () => {
    const {reason} = run('git commit -m x');
    assert.match(reason, /a commit on main/);
    assert.match(reason, /never-list/);
    assert.match(reason, /stop and ask/);
  });
});

describe('blocked anywhere (05 §8)', () => {
  const opts = {on: 'feat/login'};
  it('pushes of main, by force, deleting, of tags', () =>
    expectBlocked(
      [
        'git push origin main',
        'git push origin x:main',
        'git push origin HEAD:refs/heads/main',
        'git push -f origin x',
        'git push origin +x',
        'git push origin :x',
        'git push --tags',
        'git push origin refs/tags/v1.2.0',
        'git push origin v1.2.0',
        'git push origin tag v1.2.0',
        'git push --force-with-lease origin x',
        'git push -uf origin x',
        'git push origin --delete x',
        'git push --mirror origin',
        'git push --follow-tags origin x',
        'git push --all origin',
        'git push --prune origin',
        'git push --no-verify -u origin x',
        "git push origin 'main'",
      ],
      opts,
    ));
  it('a fetch that moves main, tags, main deleted or moved, history rewritten', () =>
    expectBlocked(
      [
        'git fetch origin feat/login:main',
        'git fetch origin +main:main',
        'git fetch -f origin main:main',
        'git tag v1.2.0',
        'git tag -a v1.2.0 -m x',
        'git tag -d v1.2.0',
        'git branch -D main',
        'git branch -d main',
        'git branch -f main origin/main',
        'git branch -M x main',
        'git rebase x main',
        'git update-ref refs/heads/main HEAD',
        'git filter-branch --all',
        'git -c core.hooksPath=/dev/null commit -m x',
        'git config core.hooksPath .nohooks',
      ],
      opts,
    ));
  it('gh: merging, releases, the repository’s settings, writes through the API', () =>
    expectBlocked(
      [
        'gh pr merge 12',
        'gh pr merge 12 --merge --delete-branch',
        'gh release create v1.2.0',
        'gh release edit v1.2.0 --draft=false',
        'gh release delete v1.2.0',
        'gh release upload v1.2.0 notes.md',
        'gh repo edit --delete-branch-on-merge',
        'gh api -X PATCH repos/o/r',
        'gh api --method=PUT repos/o/r/pulls/12/merge',
        "gh api graphql -f query='mutation { x }'",
      ],
      opts,
    ));
  it('deploys: the launchers and docker compose', () => {
    expectBlocked(
      [
        'scripts\\deploy\\docker-up.bat',
        'scripts/deploy/docker-up.bat previous',
        'cmd /c scripts\\deploy\\docker-up.bat',
        'scripts/deploy/staging-up.bat && scripts/deploy/docker-up.bat',
        'docker compose up -d',
        'docker compose -p boardless down',
        'docker compose -f docker-compose.yml up -d',
        'docker-compose restart',
      ],
      opts,
    );
    expectBlocked(
      ['.\\scripts\\deploy\\docker-up.bat 0.1.0', 'Start-Process scripts\\deploy\\docker-up.bat'],
      {
        ...opts,
        shells: ['powershell'],
      },
    );
  });
  it('what only looks like staging: prod by its file, its project or a variable', () => {
    expectBlocked(
      [
        'docker compose -f docker-compose.staging.yml up -d && docker compose up -d',
        'docker compose -f docker-compose.staging.yml -f docker-compose.yml up -d',
        'docker compose -f docker-compose.yml -f docker-compose.staging.yml up -d',
        'docker compose -p boardless-staging up -d',
        'docker compose -p boardless -f docker-compose.staging.yml down',
        'docker compose -f docker-compose.staging.yml -pboardless down',
        'docker compose -f docker-compose.staging.yml --project-name=boardless stop',
        'docker compose -f docker-compose.staging.yml --env-file .env.production up -d',
        'docker compose -f docker-compose.staging.yml --project-directory ../x up -d',
        'docker compose --file= up -d',
        'docker compose -f my-docker-compose.staging.yml up -d',
        'cmd /c "set COMPOSE_PROJECT_NAME=boardless&& docker compose -f docker-compose.staging.yml down"',
      ],
      opts,
    );
    expectBlocked(
      [
        'COMPOSE_PROJECT_NAME=boardless docker compose -f docker-compose.staging.yml down',
        'export COMPOSE_PROJECT_NAME=boardless; docker compose -f docker-compose.staging.yml down',
        'BOT_IMAGE_TAG=latest docker compose -f docker-compose.staging.yml up -d --build',
        'F=docker-compose.yml; docker compose -f $F up -d',
      ],
      {...opts, shells: ['bash']},
    );
    expectBlocked(
      [
        "$env:COMPOSE_PROJECT_NAME = 'boardless'; docker compose -f docker-compose.staging.yml down",
        "$env:AI_IMAGE_TAG = 'latest'; docker compose -f docker-compose.staging.yml up -d --build",
        `powershell -EncodedCommand ${Buffer.from("$env:COMPOSE_PROJECT_NAME='boardless'; docker compose -f docker-compose.staging.yml down", 'utf16le').toString('base64')}`,
      ],
      {...opts, shells: ['powershell']},
    );
  });
  it('more on staging than starting, stopping and a new database', () =>
    expectBlocked(
      [
        'docker compose -f docker-compose.staging.yml rm -f',
        'docker compose -f docker-compose.staging.yml run boardless-bot sh',
      ],
      opts,
    ));
  it('any other database: prod’s, or the staging one of a project beside this', () => {
    expectBlocked(
      [
        'docker compose down -v',
        'docker compose -f docker-compose.yml down --volumes',
        'docker compose -p boardless -f docker-compose.staging.yml down -v',
        'docker compose -f docker-compose.yml -f docker-compose.staging.yml down -v',
        'docker compose -f ../another-bot/docker-compose.staging.yml down -v',
        'docker compose -f docker-compose.staging.yml -f ../another-bot/docker-compose.staging.yml down -v',
        'docker compose -p boardless-staging -f ../docker-compose.staging.yml down -t 5 -v',
        'cd ../another-bot; docker compose -f docker-compose.staging.yml down --volumes=true',
        // A folder it can't tell.
        'cd -; docker compose -f docker-compose.staging.yml down -v',
        'cd "$OTHER"; docker compose -f docker-compose.staging.yml down -v',
      ],
      opts,
    );
    expectBlocked(
      [
        'COMPOSE_PROJECT_NAME=boardless docker compose -f docker-compose.staging.yml down -v',
        'docker compose -f "$OTHER/docker-compose.staging.yml" down -v',
      ],
      {...opts, shells: ['bash']},
    );
  });
  it('through a folder, a nested shell or a substitution', () => {
    expectBlocked(
      [
        'git -C . push origin main',
        'bash -c "git push origin main"',
        'bash -lc "git push origin main"',
        'cd sub; git push origin main',
        'powershell -Command "git push origin main"',
        'pwsh -NoProfile -c "git push origin main"',
        'cmd /c git push origin main',
        'git status && git push origin main',
        'git push origin main 2>&1',
        'git status; gh pr merge 12',
      ],
      opts,
    );
    expectBlocked(
      [
        'echo $(git push origin main)',
        'echo "$(git push origin main)"',
        'echo `git push origin main`',
      ],
      {
        ...opts,
        shells: ['bash'],
      },
    );
    expectBlocked(
      [
        'Set-Location sub; git push origin main',
        '& "C:\\Program Files\\GitHub CLI\\gh.exe" pr merge 12',
        'git status; if ($?) { git push origin main }',
        'iex "git push origin main"',
        `powershell -EncodedCommand ${Buffer.from('git push origin main', 'utf16le').toString('base64')}`,
      ],
      {...opts, shells: ['powershell']},
    );
    expectBlocked(['"/c/Program Files/GitHub CLI/gh.exe" pr merge 12'], {
      ...opts,
      shells: ['bash'],
    });
  });
  it('a heredoc’s or a here-string’s line that reads as a command (what it can’t tell)', () => {
    expectBlocked(['bash <<EOF\ngit push origin main\nEOF'], {...opts, shells: ['bash']});
    expectBlocked(["$s = @'\ngit push origin main\n'@"], {...opts, shells: ['powershell']});
  });
});

describe('allowed (05 §8)', () => {
  it('on a branch: commit from a file, push it, merge a sub-branch', () =>
    expectAllowed(
      [
        'git commit -F C:\\tmp\\msg.txt',
        'git commit -F "C:\\tmp\\msg.txt"',
        'git push -u origin feat/login',
        'git push -u origin HEAD',
        'git merge --no-ff feat/login-s1',
        'git merge origin/main',
        'git pull origin main',
        'git rebase origin/main',
        'git commit --amend --no-edit',
        'git commit -m "docs: never git push origin main"',
      ],
      {on: 'feat/login'},
    ));
  it('on main: the fast-forward pull, and abandoning a merge', () =>
    expectAllowed([
      'git pull --ff-only origin main',
      'git pull --ff-only',
      'git merge --abort',
      'git switch main; git pull --ff-only origin main; git branch -d feat/login',
    ]));
  it('anywhere: staging, started and stopped', () => {
    for (const on of ['main', 'feat/login']) {
      expectAllowed(
        [
          'scripts/deploy/staging-up.bat',
          'scripts/deploy/staging-up.bat 0.3.0-8840175',
          'cmd /c scripts\\deploy\\staging-up.bat',
          'docker compose -f docker-compose.staging.yml up -d --build --wait',
          'docker compose -f docker-compose.staging.yml down',
          'docker compose -f docker-compose.staging.yml down --remove-orphans -t 5',
          'docker compose -p boardless-staging -f docker-compose.staging.yml restart boardless-bot',
          'docker compose --project-name=boardless-staging --file=docker-compose.staging.yml stop',
          'docker compose --ansi never -f"C:/a folder/docker-compose.staging.yml" start',
          'docker-compose -f ./docker-compose.staging.yml up -d',
          'docker compose -f docker-compose.staging.yml logs -f',
        ],
        {on},
      );
      // Its database too, after a newer build's migration (AGENTS.md says when), by this project's own file.
      expectAllowed(
        [
          'docker compose -f docker-compose.staging.yml down -v',
          'docker compose -f docker-compose.staging.yml down --volumes',
          'docker compose -p boardless-staging -f ./docker-compose.staging.yml down -t 5 -v',
          `docker compose -f "${resolve(cwd, 'docker-compose.staging.yml')}" down -v`,
          'cd scripts; docker compose -f ../docker-compose.staging.yml down -v',
        ],
        {on},
      );
      expectAllowed(
        ['.\\scripts\\deploy\\staging-up.bat', 'Start-Process scripts\\deploy\\staging-up.bat'],
        {on, shells: ['powershell']},
      );
    }
  });
  it('staging’s new database on Windows, whose paths Claude Code, Git Bash and Node each write their own way', (t) => {
    if (process.platform !== 'win32') return t.skip('Windows only');
    const reset = (file, folder) =>
      judge(`docker compose -f "${file}" down -v`, {cwd: folder, git: stub('main')}).block;
    const slashes = cwd.replaceAll('\\', '/');
    assert.equal(reset('docker-compose.staging.yml', cwd.toLowerCase()), false);
    assert.equal(reset(`${slashes}docker-compose.staging.yml`, 'D:\\elsewhere'), false);
    const unix = slashes.replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`);
    assert.equal(reset(`${unix}docker-compose.staging.yml`, 'D:\\elsewhere'), false);
    assert.equal(reset('docker-compose.staging.yml', 'D:\\elsewhere'), true);
  });
  it('anywhere: fetches, reads, branch housekeeping, a pull request opened or read, the image’s boot check', () => {
    for (const on of ['main', 'feat/login'])
      expectAllowed(
        [
          'git fetch --prune origin',
          'git fetch origin main:main',
          'git fetch --all',
          'git tag',
          'git tag --list',
          'git tag -l "v*"',
          'git tag -n --contains HEAD',
          'git branch -d feat/login',
          'git branch --merged origin/main',
          'git branch --show-current',
          'git log --oneline main',
          'git status',
          'git diff origin/main...HEAD',
          'git worktree add ../bb-guard-try main',
          'gh pr create --base main --head x --title "t" --body-file pr.md',
          'gh pr view 12',
          'gh api repos/o/r/pulls/12',
          "gh api graphql -f query='query { viewer { login } }'",
          'docker run --rm -e APP_ENV=prod boardless-bot:candidate',
          'docker compose ps',
          'docker compose logs -f',
          'node scripts/deploy/image-tag.mjs',
          'grep -n "git push origin main" AGENTS.md',
          'echo "git push origin main"',
        ],
        {on},
      );
    expectAllowed(
      [
        '& "C:\\Program Files\\GitHub CLI\\gh.exe" pr create --base main --head x --title "t" --body-file "C:\\t\\pr.md"',
      ],
      {on: 'feat/login', shells: ['powershell']},
    );
  });
});

describe('the branch, as git tells it', () => {
  it('follows -C and cd to the folder it asks about', () => {
    const asked = [];
    const git = stub((dir) => {
      asked.push(dir);
      return dir.endsWith('bb-guard-try') ? 'main' : 'feat/login';
    });
    assert.equal(run('git commit -m x', {git}).block, false);
    assert.equal(run('git -C ../bb-guard-try commit -m x', {git}).block, true);
    assert.equal(run('cd ../bb-guard-try && git commit -m x', {git}).block, true);
    assert.equal(run('pushd ../bb-guard-try; popd; git commit -m x', {git}).block, false);
    assert.equal(asked[0], cwd);
    assert.equal(asked[1], resolve(cwd, '../bb-guard-try'));
  });
  it('judges a branch git can’t name, or a folder it can’t tell, as main', () => {
    assert.match(run('git commit -m x', {git: stub(UNKNOWN)}).reason, /cannot tell from main/);
    assert.match(
      run('git switch -c x; git commit -m y', {on: 'x'}).reason,
      /run that on its own first/,
    );
    assert.equal(run('cd $HOME/x; git commit -m x', {on: 'feat/login'}).block, true);
    assert.equal(run('git --git-dir=../x/.git commit -m x', {on: 'feat/login'}).block, true);
    assert.equal(
      run('git commit -m x', {git: stub(null)}).block,
      false,
      'a detached HEAD is not main',
    );
  });
  it('blocks amending a pushed commit, and a bare push that goes to main', () => {
    assert.equal(
      run('git commit --amend', {git: stub('feat/login', {pushed: () => true})}).block,
      true,
    );
    assert.equal(run('git push', {git: stub('x', {pushTarget: () => 'origin/main'})}).block, true);
    assert.equal(run('git push', {git: stub('x', {pushTarget: () => 'origin/x'})}).block, false);
  });
});

describe('splitting a command', () => {
  const texts = (command, shell) =>
    splitCommand(command, shell).map((part) => part.map((w) => w.text));
  it('at ; && || | & and newlines, quotes kept whole', () => {
    assert.deepEqual(texts('a "b c" && d \'e;f\' | g; h & i\nj', 'bash'), [
      ['a', 'b c'],
      ['d', 'e;f'],
      ['g'],
      ['h'],
      ['i'],
      ['j'],
    ]);
  });
  it('by each shell’s quotes and escapes', () => {
    assert.deepEqual(texts('git commit -m "a \\"b\\" c" x\\ y', 'bash'), [
      ['git', 'commit', '-m', 'a "b" c', 'x y'],
    ]);
    assert.deepEqual(texts('git commit -m \'it\'\'s\' "a `"b`""', 'powershell'), [
      ['git', 'commit', '-m', "it's", 'a "b"'],
    ]);
    assert.deepEqual(texts('"C:\\Program Files\\x.exe" a', 'bash'), [
      ['C:\\Program Files\\x.exe', 'a'],
    ]);
  });
  it('drops redirections and comments', () => {
    assert.deepEqual(texts('git tag > tags.txt 2>&1 # a note', 'bash'), [['git', 'tag']]);
    assert.deepEqual(texts('git tag 2>$null *>&1', 'powershell'), [['git', 'tag']]);
  });
  it('keeps a here-string whole as a word, and judges its lines', () => {
    const parts = texts("git commit -m @'\nfix: x\n\nbody\n'@; git status", 'powershell');
    assert.deepEqual(parts.at(-2), ['git', 'commit', '-m', 'fix: x\n\nbody']);
    assert.deepEqual(parts.at(-1), ['git', 'status']);
    assert.ok(parts.some((p) => p[0] === 'fix:'));
  });
  it('reads a heredoc’s body to its tag', () => {
    const parts = texts("git commit -F - <<'EOF'\nfix: x\nEOF\ngit status", 'bash');
    assert.deepEqual(parts[0], ['git', 'commit', '-F', '-']);
    assert.deepEqual(parts.at(-1), ['git', 'status']);
  });
  it('names a program by its file', () => {
    assert.equal(programName('C:\\Program Files\\GitHub CLI\\gh.exe'), 'gh');
    assert.equal(programName('/usr/bin/git'), 'git');
    assert.equal(programName('Set-Location'), 'set-location');
  });
  it('resolves Git Bash’s /c/… on Windows, and gives up on cd - and variables', () => {
    assert.equal(resolveDir('C:\\a', '/c/Users/x', 'win32'), 'C:\\Users\\x');
    assert.equal(resolveDir('C:\\a', '..\\b', 'win32'), 'C:\\b');
    assert.equal(resolveDir('/a', '/c/x', 'linux'), '/c/x');
    assert.equal(resolveDir('/a', '-', 'linux'), null);
    assert.equal(resolveDir('/a', '$HOME/x', 'linux'), null);
  });
});

describe('the hook', () => {
  const call = (command, tool = 'Bash') =>
    JSON.stringify({tool_name: tool, tool_input: {command}, cwd});
  const quiet = (fn) => {
    const write = process.stderr.write;
    let said = '';
    process.stderr.write = (chunk) => {
      said += chunk;
      return true;
    };
    try {
      return [fn(), said];
    } finally {
      process.stderr.write = write;
    }
  };
  it('exits 2 with the reason on stderr, 0 to let the call run', () => {
    const [code, said] = quiet(() => main(call('gh pr merge 12', 'PowerShell')));
    assert.equal(code, 2);
    assert.match(
      said,
      /^Blocked by the git guard \(\.claude\/hooks\/git-guard\.mjs\): gh pr merge/,
    );
    assert.equal(main(call('gh pr view 12')), 0);
    assert.equal(main(JSON.stringify({tool_name: 'Bash', tool_input: {}})), 0);
  });
  it('fails closed: input it can’t read blocks', () => {
    const [code, said] = quiet(() => main('not json'));
    assert.equal(code, 2);
    assert.match(said, /the git guard failed/);
  });
  it('reads a call piped by Windows PowerShell 5.1, byte-order mark and all', () => {
    assert.equal(quiet(() => main(`﻿${call('gh pr merge 12')}`))[0], 2);
    assert.equal(main(`﻿${call('gh pr view 12')}`), 0);
  });
  it('runs as Claude Code runs it: a process reading stdin', () => {
    const blocked = spawnSync(process.execPath, [guard], {
      input: call('gh pr merge 12'),
      encoding: 'utf8',
    });
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /gh pr merge/);
    const allowed = spawnSync(process.execPath, [guard], {
      input: call('gh pr view 12'),
      encoding: 'utf8',
    });
    assert.equal(allowed.status, 0);
    assert.equal(allowed.stderr, '');
  });
});
