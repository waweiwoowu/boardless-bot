import {
  ActRequest as ActRequestSchema,
  ActResponse,
  PROTOCOL,
  waits,
  type ActRequest,
  type GameEnd,
  type Health,
  type Move,
  type Profile,
} from '@boardless/ai-protocol';
import {AiError, type AiClient} from '../../src/ai/client.js';

/** What the stub answers one request with: an answer (protocol filled in), no answer until the bot gives up, or a failure. */
export type StubAnswer = {moves?: Move[]; say?: string; note?: string} | 'hang' | AiError;

/** A profile for each game the tests play, offered everywhere; and one offered in dev only. */
export const STUB_PROFILES: Profile[] = [
  profile('toy.steady', 'toy', ['阿狼', '小安', '阿福']),
  profile('spy.steady', 'spy', ['阿狼', '小安', '阿福', '小美', '阿傑']),
  profile('werewolf.steady', 'werewolf', [
    '阿狼',
    '小安',
    '阿福',
    '小美',
    '阿傑',
    '小英',
    '阿德',
    '小芳',
    '阿凱',
    '小雯',
    '阿豪',
  ]),
  profile('avalon.steady', 'avalon', ['阿狼', '小安', '阿福', '小美', '阿傑']),
  {
    ...profile('toy.trial', 'toy', ['試試']),
    about: {zh: '試用中的 AI', en: 'An AI on trial'},
    environments: ['dev'],
  },
];

function profile(id: string, game: string, names: string[]): Profile {
  return {
    id,
    game,
    version: 1,
    names,
    about: {zh: `${game} 的穩定 AI`, en: `A steady ${game} player`},
    method: 'baseline',
    environments: ['dev', 'staging', 'prod'],
  };
}

/**
 * The first option of the request's first prompt that waits on the seat — a decision, as a scripted player would
 * make it; nothing for news.
 */
export function firstOption(request: ActRequest): StubAnswer {
  if (!waits(request)) return {moves: []};
  const prompt = request.prompts.find((p) => p.options.some((o) => !o.aside))!;
  return {moves: [{prompt: prompt.key, option: prompt.options.find((o) => !o.aside)!.arg}]};
}

/**
 * A steady player for whole games: a description in words (誰是臥底 online), else the first option that isn't a pass,
 * ✅ or an aside — a seat, a side — then ✅ when the prompt has one; the pass when that is all there is.
 */
export function steady(request: ActRequest): StubAnswer {
  if (!waits(request)) return {moves: []};
  const prompt = request.prompts.find((p) => p.options.some((o) => !o.aside))!;
  if (prompt.key === 'describe') return {moves: [{text: '這個很常見'}]};
  const options = prompt.options.filter((o) => !o.aside);
  const pick = options.find((o) => !['ok', 'x', '0'].includes(o.arg)) ?? options[0]!;
  const moves: Move[] = [{prompt: prompt.key, option: pick.arg}];
  if (pick.arg !== 'ok' && options.some((o) => o.arg === 'ok')) {
    moves.push({prompt: prompt.key, option: 'ok'});
  }
  return {moves};
}

/**
 * A stub AI service (N6b's tests): it records every request and end, and answers with `answer` — scripted per test,
 * `firstOption` by default. Nothing leaves the process; answers come back at once (a resolved promise), or never
 * (`'hang'`, until the bot gives up), or as a failure.
 */
export class AiStub implements AiClient {
  readonly requests: ActRequest[] = [];
  readonly ends: GameEnd[] = [];
  /** Requests the bot gave up on (their signal aborted). */
  aborted = 0;
  answer: (request: ActRequest) => StubAnswer = firstOption;
  /** The service is down: every call fails as unreachable. */
  down = false;
  profileList: Profile[] = STUB_PROFILES;

  /** The requests for one seat, in order. */
  of(seat: number): ActRequest[] {
    return this.requests.filter((r) => r.seat === seat);
  }

  profiles(): Promise<Profile[]> {
    if (this.down) return Promise.reject(new AiError('unreachable'));
    return Promise.resolve(this.profileList);
  }

  act(request: ActRequest, signal: AbortSignal): Promise<ActResponse> {
    // Every request is of the contract (it throws otherwise), and kept as sent: the bot may change its own object.
    this.requests.push(structuredClone(ActRequestSchema.parse(request)));
    if (this.down) return Promise.reject(new AiError('unreachable'));
    const answer = this.answer(request);
    if (answer === 'hang') {
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => {
          this.aborted += 1;
          reject(new AiError('timeout'));
        }),
      );
    }
    if (answer instanceof AiError) return Promise.reject(answer);
    return Promise.resolve(ActResponse.parse({protocol: PROTOCOL, ...answer}));
  }

  end(end: GameEnd): Promise<void> {
    if (this.down) return Promise.reject(new AiError('unreachable'));
    this.ends.push(end);
    return Promise.resolve();
  }

  health(): Promise<Health> {
    if (this.down) return Promise.reject(new AiError('unreachable'));
    return Promise.resolve({
      protocol: PROTOCOL,
      status: 'ok',
      version: '0.2.0-stub',
      games: 0,
      llms: [],
    });
  }
}
