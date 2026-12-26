/**
 * `@boardless/engine` — what every game shares (03 §3): the GameModule / GameUi contracts, the seeded RNG, the
 * message and seat helpers, and the registry. Games depend on this package only; the bot depends on it and on the
 * games. The test kit is `@boardless/engine/testkit`; the dev-only toy game is `@boardless/engine/toy`.
 */
export {
  isOpen,
  isRejection,
  reject,
  type Actor,
  type ArtName,
  type AutoplayFor,
  type CardButton,
  type Command,
  type Deadline,
  type DevDeal,
  type DevStance,
  type GameArt,
  type GameCard,
  type GameResult,
  type GameDef,
  type GameEvent,
  type GameModule,
  type GameUi,
  type Issue,
  type Outcome,
  type PlayerRecord,
  type Prompt,
  type PromptOption,
  type Rejection,
  type SeatResult,
  type Section,
  type SettingField,
  type SettingsSpec,
  type SetupInput,
  type StoredEvent,
  type Viewer,
} from './contract.js';
export {pinRoles} from './dev.js';
export {
  clipText,
  LINE_WIDTH,
  linesAbove,
  messageHeight,
  packLines,
  SCREEN_HEIGHT,
  textLines,
  textWidth,
} from './phone.js';
export {createRegistry, GameRegistry} from './registry.js';
export {createRng, deriveRng, type Rng} from './rng.js';
export {parseSeatList, type SeatListResult} from './seats.js';
export {
  aroundTable,
  nextAround,
  passTurn,
  speakerOf,
  speechTalk,
  startTurns,
  turnDeadline,
  turnsDone,
  upcoming,
  type Turns,
} from './speech.js';
export {MODES, type Lang, type Mode, type Seat} from './types.js';
export {
  buttonSeat,
  cardSeat,
  pick,
  seatLabel,
  seatStatusMark,
  TextBuilder,
  type ButtonStyle,
  type RenderContext,
  type SeatInfo,
  type TextRange,
  type UiButton,
  type UiMessage,
  type UiPhoto,
} from './ui.js';
