// The git guard: a PreToolUse hook on the Bash and PowerShell tools that blocks the standing grant's never-list
// (AGENTS.md, "What a session may do with git"). It reads the tool call as JSON on stdin, splits the command into its
// parts, follows `cd`, `git -C` and nested shells (`bash -c`, `powershell -Command`, `cmd /c`), asks git which branch
// is checked out, and exits 2 with the reason on stderr when a part is the owner's to run. Any error blocks too.
//   node .claude/hooks/git-guard.mjs < tool-call.json      (what Claude Code runs; .claude/settings.json registers it)
//   node --test .claude/hooks/git-guard.test.mjs           (its tests, the branch stubbed)
// It reads text, not a shell: a script that runs git, an alias or Node's child_process passes it, and so do the deny
// rules beside it. It is not a security boundary; the reviewer who merges is. It errs toward blocking: a person can
// always run the command. Design: .tasks/analysis/20261120_agent-guides-and-git-grant/05_target.md (section 8).
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {posix, win32} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

/** The branch only people commit to, merge into and push. */
export const PROTECTED = 'main';
/** A branch git couldn't name (a missing folder, a `--git-dir`, a switch earlier in the same command): judged as main. */
export const UNKNOWN = Symbol('unknown branch');

// ---------------------------------------------------------------------------------------------------------------
// Splitting a command into its parts

/**
 * The parts of a command line, each a list of words `{text, raw}`: `text` with the quotes and escapes removed, `raw`
 * as typed (it tells `>` from `'>'`). Parts end at `;`, `&&`, `||`, `|`, `&`, a newline, and a bracket outside quotes
 * (`( ) { }`: subshells, `$(…)`, PowerShell's script blocks). A heredoc's or a here-string's lines, and the inside of
 * a `$(…)` or a backtick substitution, are parts of their own, so a body that reads as a command is judged as one.
 * `shell`: 'bash', 'powershell' or 'cmd' — they differ in quotes and escapes.
 */
export function splitCommand(command, shell = 'bash') {
  const parts = [];
  let words = [];
  let text = null;
  let raw = '';
  const heredocs = [];
  const s = command;
  const n = s.length;
  let i = 0;

  const endWord = () => {
    if (text === null) return;
    const word = {text, raw};
    words.push(word);
    text = null;
    raw = '';
    if (shell === 'bash') noteHeredoc(word);
  };
  const endPart = () => {
    endWord();
    if (words.length) parts.push(words);
    words = [];
  };
  const add = (ch, rawCh = ch) => {
    text = (text ?? '') + ch;
    raw += rawCh;
  };
  const nested = (body, inner = shell) => {
    for (const part of splitCommand(body, inner)) parts.push(part);
  };
  // `<<TAG`, `<<-TAG`, `<< 'TAG'`: the body is read at the next newline.
  let tagNext = null;
  function noteHeredoc(word) {
    if (tagNext) {
      heredocs.push({tag: word.text, dash: tagNext.dash});
      tagNext = null;
      return;
    }
    const m = word.raw.match(/^\d*<<(-?)(.*)$/s);
    if (!m || word.raw.startsWith('<<<')) return;
    const tag = word.text.replace(/^\d*<<-?/, '');
    if (tag) heredocs.push({tag, dash: m[1] === '-'});
    else tagNext = {dash: m[1] === '-'};
  }
  const readLine = () => {
    let end = s.indexOf('\n', i);
    if (end < 0) end = n;
    const line = s.slice(i, end).replace(/\r$/, '');
    i = end + 1;
    return line;
  };
  // The text up to the bracket that closes the one just opened, quotes ignored: good enough for `$(…)`.
  const closing = (from, open, close) => {
    let depth = 1;
    for (let j = from; j < n; j++) {
      if (s[j] === open) depth++;
      else if (s[j] === close && --depth === 0) return j;
    }
    return n;
  };

  while (i < n) {
    const ch = s[i];
    const next = s[i + 1];

    if (ch === '\n' || (ch === '\r' && next === '\n')) {
      i += ch === '\r' ? 2 : 1;
      endPart();
      for (const doc of heredocs.splice(0)) {
        while (i < n) {
          const line = readLine();
          if ((doc.dash ? line.replace(/^\t+/, '') : line) === doc.tag) break;
          nested(line);
        }
      }
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      endWord();
      i++;
      continue;
    }
    if (ch === '#' && text === null) {
      // A comment runs to the end of the line.
      while (i < n && s[i] !== '\n') i++;
      continue;
    }
    if (ch === ';') {
      endPart();
      i++;
      continue;
    }
    if (ch === '|') {
      endPart();
      i += next === '|' ? 2 : 1;
      continue;
    }
    if (ch === '&') {
      if (next === '&') {
        endPart();
        i += 2;
        continue;
      }
      // `2>&1`, `&>file`, `>&2`: a redirection, part of the word.
      if (next === '>' || /[<>]$/.test(raw)) {
        add(ch);
        i++;
        continue;
      }
      // bash's background, PowerShell's call operator (`& "C:\…\gh.exe" pr merge`): either way a new part.
      endPart();
      i++;
      continue;
    }
    if (ch === '$' && next === '(' && shell !== 'cmd') {
      const end = closing(i + 2, '(', ')');
      nested(s.slice(i + 2, end));
      add('$()');
      i = end + 1;
      continue;
    }
    if ('(){}'.includes(ch)) {
      endPart();
      i++;
      continue;
    }

    if (shell === 'bash') {
      if (ch === '\\') {
        if (next === '\n') i += 2;
        else {
          add(next ?? '', ch + (next ?? ''));
          i += 2;
        }
        continue;
      }
      if (ch === '`') {
        const end = s.indexOf('`', i + 1);
        const stop = end < 0 ? n : end;
        nested(s.slice(i + 1, stop));
        add('``');
        i = stop + 1;
        continue;
      }
      if (ch === "'" || (ch === '$' && next === "'")) {
        const ansi = ch === '$';
        let j = i + (ansi ? 2 : 1);
        let out = '';
        while (j < n && s[j] !== "'") {
          if (ansi && s[j] === '\\' && j + 1 < n) {
            out += s[j + 1];
            j += 2;
          } else out += s[j++];
        }
        add(out, s.slice(i, j + 1));
        i = j + 1;
        continue;
      }
      if (ch === '"') {
        let j = i + 1;
        let out = '';
        while (j < n && s[j] !== '"') {
          if (s[j] === '\\' && '"\\$`\n'.includes(s[j + 1] ?? '')) {
            if (s[j + 1] !== '\n') out += s[j + 1];
            j += 2;
          } else if (s[j] === '$' && s[j + 1] === '(') {
            const end = closing(j + 2, '(', ')');
            nested(s.slice(j + 2, end));
            out += '$()';
            j = end + 1;
          } else if (s[j] === '`') {
            const end = s.indexOf('`', j + 1);
            const stop = end < 0 ? n : end;
            nested(s.slice(j + 1, stop));
            out += '``';
            j = stop + 1;
          } else out += s[j++];
        }
        add(out, s.slice(i, j + 1));
        i = j + 1;
        continue;
      }
    }

    if (shell === 'powershell') {
      if (ch === '`') {
        if (next === '\n' || (next === '\r' && s[i + 2] === '\n')) i += next === '\r' ? 3 : 2;
        else {
          add(next ?? '', ch + (next ?? ''));
          i += 2;
        }
        continue;
      }
      // A here-string: @' or @" at the end of a line, closed by '@ or "@ at the start of one. Its lines are parts.
      if (ch === '@' && (next === "'" || next === '"') && /^[ \t]*\r?\n/.test(s.slice(i + 2))) {
        const q = next;
        i = s.indexOf('\n', i) + 1;
        const body = [];
        while (i < n) {
          const lineStart = i;
          const line = readLine();
          if (line.startsWith(`${q}@`)) {
            i = lineStart + 2; // the command goes on after the closing '@
            break;
          }
          body.push(line);
          nested(line);
        }
        add(body.join('\n'), `@${q}…${q}@`);
        continue;
      }
      if (ch === "'") {
        let j = i + 1;
        let out = '';
        while (j < n) {
          if (s[j] === "'" && s[j + 1] === "'") {
            out += "'";
            j += 2;
          } else if (s[j] === "'") break;
          else out += s[j++];
        }
        add(out, s.slice(i, j + 1));
        i = j + 1;
        continue;
      }
      if (ch === '"') {
        let j = i + 1;
        let out = '';
        while (j < n) {
          if (s[j] === '`' && j + 1 < n) {
            out += s[j + 1];
            j += 2;
          } else if (s[j] === '"' && s[j + 1] === '"') {
            out += '"';
            j += 2;
          } else if (s[j] === '"') break;
          else if (s[j] === '$' && s[j + 1] === '(') {
            const end = closing(j + 2, '(', ')');
            nested(s.slice(j + 2, end));
            out += '$()';
            j = end + 1;
          } else out += s[j++];
        }
        add(out, s.slice(i, j + 1));
        i = j + 1;
        continue;
      }
    }

    if (shell === 'cmd') {
      if (ch === '^') {
        add(next ?? '', ch + (next ?? ''));
        i += 2;
        continue;
      }
      if (ch === '"') {
        const end = s.indexOf('"', i + 1);
        const stop = end < 0 ? n : end;
        add(s.slice(i + 1, stop), s.slice(i, stop + 1));
        i = stop + 1;
        continue;
      }
    }

    add(ch);
    i++;
  }
  endPart();
  return parts.map(withoutRedirections);
}

/** A part's words less its redirections (`> file`, `2>&1`, `2>$null`, `<<EOF`): they aren't arguments. */
function withoutRedirections(words) {
  const out = [];
  for (let k = 0; k < words.length; k++) {
    const r = words[k].raw;
    if (!/^(?:\d+|\*)?(?:>>?|<<?<?-?|>&|&>>?|<&)/.test(r)) {
      out.push(words[k]);
      continue;
    }
    // A bare operator takes the next word as its target.
    if (/^(?:\d+|\*)?(?:>>?|<<?<?-?|>&|&>>?|<&)$/.test(r)) k++;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Judging the parts

/** The name a program is called by: `C:\Program Files\GitHub CLI\gh.exe` → `gh`. */
export function programName(word) {
  const base = word.split(/[\\/]/).pop() ?? '';
  return base.toLowerCase().replace(/\.(?:exe|cmd|com)$/, '');
}

/** A long option, or an abbreviation of it git would accept (at least `min` characters). */
const long = (arg, name, min = name.length) => arg.length >= min && name.startsWith(arg);
/** A cluster of short options (`-nm`), each letter until one that takes a value. */
function shortFlags(arg, takesValue = '') {
  if (!/^-[^-]/.test(arg)) return '';
  let out = '';
  for (const c of arg.slice(1)) {
    out += c;
    if (takesValue.includes(c)) break;
  }
  return out;
}
const stripHeads = (ref) => ref.replace(/^refs\/heads\//, '');
const isProtected = (ref) => stripHeads(ref) === PROTECTED;

/** A folder after `cd <arg>` from `base`; null when it can't be told (`cd -`, a variable). */
export function resolveDir(base, arg, platform = process.platform) {
  if (base === null) return null;
  if (arg === undefined || arg === '~') return homedir();
  if (arg === '-' || /[$%]/.test(arg)) return null;
  const path = platform === 'win32' ? win32 : posix;
  let target = arg.replace(/^~(?=[\\/])/, homedir());
  // Git Bash's /c/Users/… is C:\Users\… on Windows.
  if (platform === 'win32')
    target = target.replace(/^\/([a-zA-Z])(?=\/|$)/, (_, drive) => `${drive.toUpperCase()}:`);
  return path.resolve(base, target);
}

const BLOCK_TAIL =
  'It is on the standing grant\'s never-list (AGENTS.md, "What a session may do with git"): stop and ask the ' +
  'person you work for, and print the command for them to run. Never spell it another way.';

/**
 * The verdict on a command: `{block: false}`, or `{block: true, reason}`. `opts`:
 * - `shell`: 'bash' (the Bash tool), 'powershell' (the PowerShell tool) or 'cmd';
 * - `cwd`: the folder the command starts in;
 * - `git`: what is asked of git, each `(dir, …)`: `branch` (a name, null when detached, UNKNOWN when git can't say),
 *   `isTag(dir, name)`, `pushed(dir)` (HEAD is on a remote branch), `pushTarget(dir)` (where a bare `git push` goes,
 *   `origin/x`, or null). The tests stub them; `gitAsker()` asks the real git.
 */
export function judge(command, opts = {}) {
  const ctx = {
    shell: opts.shell ?? 'bash',
    git: opts.git ?? gitAsker(),
    platform: opts.platform ?? process.platform,
  };
  const state = {dir: opts.cwd ?? process.cwd(), stack: [], unsure: new Set(), composeEnv: false};
  const reason = judgeText(command, ctx.shell, ctx, state, 0);
  return reason ? {block: true, reason: `${reason}. ${BLOCK_TAIL}`} : {block: false};
}

function judgeText(command, shell, ctx, state, depth) {
  if (depth > 4) return 'a command nested more than four shells deep';
  if (COMPOSE_ENV.test(command)) state.composeEnv = true;
  for (const words of splitCommand(command, shell)) {
    const reason = judgeWords(words, ctx, state, depth);
    if (reason) return reason;
  }
  return null;
}

const WRAPPERS = new Set([
  'env',
  'command',
  'exec',
  'nohup',
  'time',
  'sudo',
  'call',
  'wsl',
  'noglob',
  'builtin',
]);
// Prod's launcher. staging-up.bat passes: it starts the test bot, as a compose project of its own.
const LAUNCHER = /(?:^|[\\/]|deploy)docker-up(?:\.bat)?$/i;

function judgeWords(all, ctx, state, depth) {
  let words = all.map((w) => w.text);
  // Leading assignments (`FOO=1 git …`), wrappers (`env`, `command`, `call`) and PowerShell's `.` and `&`.
  for (;;) {
    if (!words.length) return null;
    const first = words[0];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(first)) words = words.slice(1);
    else if (WRAPPERS.has(programName(first)) || first === '.' || first === '&') {
      words = words.slice(1);
      while (words.length && /^-/.test(words[0]) && words.length > 1) words = words.slice(1);
    } else break;
  }
  const [first, ...args] = words;
  const prog = programName(first);
  const sub = (text, shell) => judgeText(text, shell, ctx, state, depth + 1);

  if (LAUNCHER.test(first)) return `${first} deploys to prod: deploying is the owner's`;

  switch (prog) {
    case 'cd':
    case 'chdir':
    case 'set-location':
    case 'sl':
    case 'pushd':
    case 'push-location': {
      // `cd -` is the folder before: not known here. Options (`-P`, `-Path`) are skipped.
      const to = args.find((a) => a === '-' || !a.startsWith('-'));
      if (prog === 'pushd' || prog === 'push-location') state.stack.push(state.dir);
      state.dir = resolveDir(state.dir, to, ctx.platform);
      return null;
    }
    case 'popd':
    case 'pop-location':
      state.dir = state.stack.length ? state.stack.pop() : null;
      return null;
    case 'git':
      return judgeGit(args, ctx, state);
    case 'gh':
      return judgeGh(args);
    case 'docker':
      return judgeDocker(args, ctx, state);
    case 'docker-compose':
      return judgeCompose(args, ctx, state);
    case 'bash':
    case 'sh':
    case 'zsh':
    case 'dash':
    case 'ksh': {
      // `bash -c CMD`, `bash -lc CMD`: the first argument after the options is the command.
      let k = 0;
      let c = false;
      for (; k < args.length && /^[-+]/.test(args[k]); k++) {
        if (/^-[^-]*c/.test(args[k])) c = true;
        if (/^[-+]O$|^-o$/.test(args[k])) k++;
      }
      return c && k < args.length ? sub(args[k], 'bash') : null;
    }
    case 'powershell':
    case 'pwsh':
    case 'powershell_ise':
      return judgePowerShell(args, sub);
    case 'cmd': {
      const at = args.findIndex((a) => /^\/[ck]/i.test(a));
      if (at < 0) return null;
      const rest = [args[at].slice(2), ...args.slice(at + 1)].filter(Boolean);
      return sub(rest.join(' '), 'cmd');
    }
    case 'iex':
    case 'invoke-expression':
      return sub(args.filter((a) => !/^-command$/i.test(a)).join(' '), 'powershell');
    case 'start-process':
    case 'saps':
    case 'start': {
      const kept = [];
      for (let k = 0; k < args.length; k++) {
        if (/^-(?:filepath|argumentlist|wait|nonewwindow|passthru)$/i.test(args[k])) continue;
        if (/^-(?:workingdirectory|windowstyle|verb|redirectstandard\w+)$/i.test(args[k])) {
          k++;
          continue;
        }
        kept.push(...args[k].split(',').filter(Boolean));
      }
      return kept.length ? sub(kept.map(quoteFor).join(' '), 'powershell') : null;
    }
    default:
      return null;
  }
}

/** A word quoted again for PowerShell, so that a path with spaces stays one word. */
const quoteFor = (w) => (/[\s'"`;&|(){}]/.test(w) ? `'${w.replace(/'/g, "''")}'` : w);

function judgePowerShell(args, sub) {
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (/^[-/](?:c|co|com|comm|comma|comman|command)$/i.test(a))
      return sub(args.slice(k + 1).join(' '), 'powershell');
    if (/^[-/](?:e|ec|en|enc|enco|encod|encode|encoded|encodedc\w*)$/i.test(a)) {
      const text = Buffer.from(args[k + 1] ?? '', 'base64').toString('utf16le');
      return sub(text, 'powershell');
    }
    if (/^[-/](?:f|fi|fil|file)$/i.test(a)) return null; // a script: not readable from here
    if (
      /^[-/](?:executionpolicy|ep|ex|windowstyle|w|version|v|inputformat|if|outputformat|of|configurationname|workingdirectory|wd|psconsolefile|settingsfile)$/i.test(
        a,
      )
    ) {
      k++;
      continue;
    }
    if (/^[-/]/.test(a)) continue;
    // Windows PowerShell runs what follows its options as a command.
    return sub(args.slice(k).join(' '), 'powershell');
  }
  return null;
}

// --- git

function judgeGit(argv, ctx, state) {
  let dir = state.dir;
  let unsure = false;
  let k = 0;
  // git's own options, before the subcommand.
  for (; k < argv.length && argv[k].startsWith('-'); k++) {
    const a = argv[k];
    if (a === '-C') dir = resolveDir(dir, argv[++k], ctx.platform);
    else if (a === '-c') {
      if (/^core\.hookspath=/i.test(argv[++k] ?? ''))
        return 'git -c core.hooksPath=… skips the hooks';
    } else if (/^--(?:git-dir|work-tree)$/.test(a)) {
      unsure = true;
      k++;
    } else if (/^--(?:git-dir|work-tree)=/.test(a)) unsure = true;
    else if (/^--(?:namespace|config-env|super-prefix)$/.test(a)) k++;
  }
  const subcommand = argv[k];
  const args = argv.slice(k + 1);
  if (!subcommand) return null;

  const key = dir === null ? null : ctx.platform === 'win32' ? dir.toLowerCase() : dir;
  let cached;
  const branch = () => {
    if (unsure || dir === null || state.unsure.has(key)) return UNKNOWN;
    if (cached === undefined) cached = ctx.git.branch(dir);
    return cached;
  };
  const onMain = () => {
    const b = branch();
    return b === PROTECTED || b === UNKNOWN;
  };
  const where = () => {
    if (branch() !== UNKNOWN) return `on ${PROTECTED}`;
    const why =
      dir === null
        ? 'in a folder it cannot resolve'
        : unsure
          ? 'with --git-dir or --work-tree'
          : state.unsure.has(key)
            ? 'after a switch or checkout in the same command: run that on its own first'
            : 'where git cannot name the branch';
    return `on a branch the guard cannot tell from main (${why})`;
  };

  if (args.some((a) => long(a, '--no-verify', 9)))
    return `git ${subcommand} --no-verify skips the hooks`;

  switch (subcommand) {
    case 'commit': {
      if (args.some((a) => shortFlags(a, 'mFCctuS').includes('n')))
        return 'git commit -n skips the hooks (it is --no-verify)';
      if (onMain()) return `a commit ${where()}: main takes merges of reviewed pull requests only`;
      if (args.some((a) => long(a, '--amend', 4)) && pushedOrUnsure(ctx, dir))
        return 'git commit --amend of a commit that is already on the remote';
      return null;
    }
    case 'merge':
    case 'rebase':
    case 'cherry-pick':
    case 'revert':
    case 'am': {
      if (args.some((a) => a === '--abort' || a === '--quit')) return null;
      if (onMain())
        return `git ${subcommand} ${where()}: main takes merges of reviewed pull requests only`;
      if (subcommand === 'rebase') {
        const pos = positionals(args, [
          '--onto',
          '-s',
          '--strategy',
          '-X',
          '--strategy-option',
          '-x',
          '--exec',
        ]);
        if (pos.slice(1).some(isProtected)) return 'git rebase of main';
      }
      return null;
    }
    case 'push':
      return judgePush(args, ctx, dir, onMain, where);
    case 'pull':
    case 'fetch':
      return judgeFetch(subcommand, args, onMain, where);
    case 'tag':
      return judgeTag(args);
    case 'branch': {
      const changes = args.some(
        (a) =>
          /^--(?:delete|force|move|copy)$/.test(a) ||
          /[dDfmMcC]/.test(shortFlags(a, 'u')) ||
          /^--set-upstream-to/.test(a),
      );
      if (changes && args.some((a) => !a.startsWith('-') && isProtected(a)))
        return 'a git branch command that deletes, moves, copies or forces main';
      return null;
    }
    case 'update-ref':
      if (args.some((a) => isProtected(a) || a.startsWith('refs/tags/')))
        return 'git update-ref of main or a tag';
      return null;
    case 'filter-branch':
    case 'filter-repo':
    case 'replace':
      return `git ${subcommand} rewrites history`;
    case 'send-pack':
    case 'http-push':
      return `git ${subcommand} pushes`;
    case 'config':
      if (
        args.some((a) => /^core\.hookspath$/i.test(a)) &&
        !args.some((a) => /^(?:--get|--get-all|-l|--list|get)$/.test(a))
      )
        return 'git config core.hooksPath turns the hooks off';
      return null;
    case 'switch':
    case 'checkout':
      // The branch may change: what follows in the same command is judged as if on main.
      if (!(subcommand === 'checkout' && args.includes('--')) && key !== null)
        state.unsure.add(key);
      return null;
    default:
      return null;
  }
}

function pushedOrUnsure(ctx, dir) {
  try {
    return dir === null || ctx.git.pushed(dir);
  } catch {
    return true;
  }
}

/** The arguments that aren't options or an option's value. */
function positionals(args, valued = []) {
  const out = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === '--') return [...out, ...args.slice(k + 1)];
    if (valued.includes(a)) k++;
    else if (!a.startsWith('-')) out.push(a);
  }
  return out;
}

function judgePush(args, ctx, dir, onMain, where) {
  const flags = args.map((a) => shortFlags(a, 'o')).join('');
  if (flags.includes('f') || args.some((a) => /^--force/.test(a))) return 'a force-push';
  if (flags.includes('d') || args.some((a) => long(a, '--delete', 4)))
    return 'a push that deletes a remote branch';
  if (args.some((a) => long(a, '--mirror', 4))) return 'git push --mirror';
  if (args.some((a) => long(a, '--tags', 4) || long(a, '--follow-tags', 5)))
    return 'a push of tags';
  if (args.some((a) => long(a, '--all', 4) || long(a, '--branches', 4)))
    return 'a push of every branch, main with them';
  if (args.some((a) => long(a, '--prune', 5))) return 'git push --prune deletes remote branches';
  const pos = positionals(args, ['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
  const specs = pos.slice(1);
  if (!specs.length) {
    if (onMain()) return `a push ${where()}`;
    let target = null;
    try {
      target = dir === null ? null : ctx.git.pushTarget(dir);
    } catch {
      target = null;
    }
    if (target && target.split('/').pop() === PROTECTED) return `a push to ${target}`;
    return null;
  }
  for (const spec of specs) {
    if (spec === 'tag') return 'a push of a tag';
    if (spec.startsWith('+')) return `a force-push (${spec})`;
    if (spec.startsWith(':')) return `a push that deletes ${spec.slice(1)} on the remote`;
    const [src, dst = src] = spec.split(':');
    if (isProtected(src) || isProtected(dst))
      return `a push of main${spec === PROTECTED ? '' : ` (${spec})`}`;
    if (src.startsWith('refs/tags/') || dst.startsWith('refs/tags/'))
      return `a push of a tag (${spec})`;
    if ((src === 'HEAD' || src === '@') && spec === src && onMain())
      return `a push of HEAD ${where()}`;
    let tag = false;
    try {
      tag = dir !== null && ctx.git.isTag(dir, src);
    } catch {
      tag = false;
    }
    if (tag) return `a push of the tag ${src}`;
  }
  return null;
}

function judgeFetch(subcommand, args, onMain, where) {
  const forced = args.some((a) => /^--force$/.test(a) || shortFlags(a, 'jo').includes('f'));
  const many = args.some((a) => a === '--all' || a === '--multiple');
  const pos = positionals(args, [
    '-s',
    '--strategy',
    '-X',
    '--strategy-option',
    '--depth',
    '--shallow-since',
    '--shallow-exclude',
    '-j',
    '--jobs',
    '-o',
    '--server-option',
    '--upload-pack',
    '--negotiation-tip',
  ]);
  const specs = many ? [] : pos.slice(1);
  for (const spec of specs) {
    if (!spec.includes(':')) continue;
    const plus = spec.startsWith('+');
    const [src, dst] = spec.replace(/^\+/, '').split(':');
    const intoMain = isProtected(dst) || /^(?:refs\/heads\/)?\*$/.test(dst);
    if (intoMain && (plus || forced || !isProtected(src)))
      return `git ${subcommand} ${spec} moves main`;
  }
  if (subcommand === 'pull' && onMain()) {
    if (!args.includes('--ff-only')) return `git pull ${where()} without --ff-only`;
    if (args.some((a) => a === '-r' || /^--rebase(?:=(?!false).*)?$/.test(a)))
      return `git pull --rebase ${where()}`;
    if (specs.some((spec) => !isProtected(spec.split(':')[0])))
      return `a pull of another branch into main`;
  }
  return null;
}

function judgeTag(args) {
  const creates = args.some(
    (a) =>
      /^--(?:annotate|sign|local-user|force|delete|message|file|create-reflog)/.test(a) ||
      /[asufdmF]/.test(shortFlags(a, 'umF')),
  );
  if (creates) return 'git tag creating or deleting a tag';
  if (
    args.some(
      (a) => a === '-l' || a === '--list' || a === '-v' || a === '--verify' || /^-[^-]*l/.test(a),
    )
  )
    return null;
  const pos = positionals(args, [
    '--contains',
    '--no-contains',
    '--points-at',
    '--merged',
    '--no-merged',
    '--sort',
    '--format',
    '--color',
    '--column',
  ]);
  return pos.length ? `git tag ${pos[0]} creates a tag` : null;
}

// --- gh and docker

function judgeGh(args) {
  const words = [];
  let method = null;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === '-R' || a === '--repo' || a === '--hostname') k++;
    else if (a === '-X' || a === '--method') method = args[++k] ?? '';
    else if (/^-X./.test(a)) method = a.slice(2);
    else if (/^--method=/.test(a)) method = a.slice('--method='.length);
    else if (!a.startsWith('-')) words.push(a);
  }
  const [group, action] = words;
  if (group === 'pr' && action === 'merge')
    return 'gh pr merge: a pull request is merged by its author, a person';
  if (
    group === 'release' &&
    ['create', 'edit', 'delete', 'upload', 'delete-asset'].includes(action)
  )
    return `gh release ${action}: releases are the owner's`;
  if (
    group === 'repo' &&
    ['edit', 'delete', 'rename', 'archive', 'unarchive', 'sync'].includes(action)
  )
    return `gh repo ${action}: the repository's settings and branches are the owner's`;
  if ((group === 'secret' || group === 'variable') && ['set', 'delete', 'remove'].includes(action))
    return `gh ${group} ${action}: a setting on GitHub`;
  if (group === 'api') {
    if (method !== null && method.toUpperCase() !== 'GET')
      return `gh api -X ${method}: a write through GitHub's API`;
    if (args.some((a) => /\bmutation\b/.test(a)))
      return "gh api graphql with a mutation: a write through GitHub's API";
  }
  return null;
}

const COMPOSE_CHANGES = new Set([
  'up',
  'down',
  'start',
  'stop',
  'restart',
  'kill',
  'rm',
  'run',
  'create',
  'pause',
  'unpause',
]);

const COMPOSE_VALUES = new Set([
  '-f',
  '--file',
  '-p',
  '--project-name',
  '--project-directory',
  '--env-file',
  '--profile',
  '--ansi',
  '--progress',
  '--parallel',
]);

// Staging is a session's to start and stop: its containers, images and database are its own, on the test bot.
const STAGING_FILE = /(?:^|[\\/])docker-compose\.staging\.yml$/i;
/** This project's: `down -v` deletes a database, and the owner's other projects have a file of that name too. */
const OWN_STAGING_FILE = fileURLToPath(
  new URL('../../docker-compose.staging.yml', import.meta.url),
);
const STAGING_PROJECT = 'boardless-staging';
const STAGING_CHANGES = new Set(['up', 'down', 'start', 'stop', 'restart']);
/** Variables that point compose at another project, file or image than the line itself says. */
const COMPOSE_ENV = /\b(?:COMPOSE_[A-Z_]+|(?:BOT|AI)_IMAGE_TAG)\b/i;

function judgeDocker(args, ctx, state) {
  let k = 0;
  for (; k < args.length && args[k].startsWith('-'); k++)
    if (/^(?:-H|--host|-c|--context|--config|-l|--log-level)$/.test(args[k])) k++;
  return args[k] === 'compose' ? judgeCompose(args.slice(k + 1), ctx, state) : null;
}

function judgeCompose(args, ctx, state) {
  const options = []; // compose's own, before the action: [name, value]
  let k = 0;
  for (; k < args.length && args[k].startsWith('-'); k++) {
    const a = args[k];
    const end = a.startsWith('--') ? a.indexOf('=') : a.length > 2 ? 2 : -1; // `--file=x`, `-fx`
    if (end > 0) options.push([a.slice(0, end), a.slice(end).replace(/^=/, '')]);
    else options.push([a, COMPOSE_VALUES.has(a) ? (args[++k] ?? '') : '']);
  }
  const action = args[k];
  if (!COMPOSE_CHANGES.has(action)) return null;
  if (!isStaging(options, state)) return `docker compose ${action}: deploying is the owner's`;
  if (!STAGING_CHANGES.has(action))
    return `docker compose ${action} on staging: a session only starts and stops it`;
  const deletes =
    action === 'down' && args.slice(k + 1).some((a) => /^(?:--volumes\b|-[a-z]*v)/i.test(a));
  if (deletes && !options.filter(isFile).every(([, file]) => isOwnStaging(file, ctx, state)))
    return "docker compose down -v deletes a database, and not by this project's docker-compose.staging.yml";
  return null;
}

const isFile = ([name]) => name === '-f' || name === '--file';

/** Is it this project's own staging file, seen from the folder the line runs in? */
function isOwnStaging(file, ctx, state) {
  const path = resolveDir(state.dir, file, ctx.platform);
  const same = (p) => (ctx.platform === 'win32' ? p.toLowerCase() : p);
  return path !== null && same(path) === same(OWN_STAGING_FILE);
}

/** Staging and nothing else, by what the line says: its file, by itself, and no project name but its own. */
function isStaging(options, state) {
  return (
    !state.composeEnv &&
    options.some(isFile) &&
    options.every((option) => {
      const [name, value] = option;
      if (isFile(option)) return STAGING_FILE.test(value);
      if (name === '-p' || name === '--project-name') return value === STAGING_PROJECT;
      return name === '--ansi' || name === '--progress' || name === '--parallel';
    })
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Asking git, and the hook itself

/** What the guard asks the real git, in a folder. Each throws nothing: a failure is UNKNOWN, or "yes" where it blocks. */
export function gitAsker() {
  const run = (dir, ...args) =>
    execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  return {
    branch(dir) {
      try {
        return run(dir, 'symbolic-ref', '--short', '-q', 'HEAD') || null;
      } catch (err) {
        return err?.status === 1 ? null : UNKNOWN; // 1: a detached HEAD; anything else: git couldn't tell
      }
    },
    isTag(dir, name) {
      try {
        run(dir, 'show-ref', '--verify', '--quiet', `refs/tags/${name}`);
        return true;
      } catch {
        return false;
      }
    },
    pushed(dir) {
      try {
        return run(dir, 'branch', '-r', '--contains', 'HEAD') !== '';
      } catch {
        return true;
      }
    },
    pushTarget(dir) {
      try {
        return run(dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{push}') || null;
      } catch {
        return null;
      }
    },
  };
}

/** The hook: the tool call on stdin, exit 0 to let it run, exit 2 (the reason on stderr) to block it. */
export function main(stdin = readFileSync(0, 'utf8')) {
  let verdict;
  try {
    // Windows PowerShell 5.1 pipes text to a program with a byte-order mark: a hand-run check has one.
    const call = JSON.parse(stdin.replace(/^﻿/, ''));
    const command = call?.tool_input?.command;
    if (typeof command !== 'string') return 0;
    verdict = judge(command, {
      shell: call.tool_name === 'PowerShell' ? 'powershell' : 'bash',
      cwd: call.cwd || process.cwd(),
    });
  } catch (err) {
    verdict = {
      block: true,
      reason: `the git guard failed (${String(err?.message ?? err).split('\n')[0]}), so it blocks`,
    };
  }
  if (!verdict.block) return 0;
  process.stderr.write(
    `Blocked by the git guard (.claude/hooks/git-guard.mjs): ${verdict.reason}\n`,
  );
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
