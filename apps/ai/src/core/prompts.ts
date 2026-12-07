import {readFileSync} from 'node:fs';
import type {Lang} from '@boardless/engine';

/**
 * An LLM player's prompt files (0.2.0's N8): `apps/ai/prompts/<game>/<name>.<lang>.txt`, one per language, plain
 * text written for the model. They are read once, when the player's module loads, so a missing or empty file stops
 * the service at boot rather than at a table. Plain text, not Markdown: to CI and the image a `.md` is a doc
 * (`ci.yml`'s `paths`, `.dockerignore`), and a prompt is code. The image copies the folder (apps/ai's Dockerfile).
 */

/** The prompts' folder: `apps/ai/prompts/`, from `src/core/` and from `dist/core/` alike. */
export const PROMPTS_DIR = new URL('../../prompts/', import.meta.url);

/** A prompt by its name, in each language. */
export type Prompts<N extends string> = Readonly<Record<N, Readonly<Record<Lang, string>>>>;

/** The game's prompts by name, read now; throws naming the file that is missing or empty. */
export function loadPrompts<N extends string>(
  game: string,
  names: readonly N[],
  dir: URL = PROMPTS_DIR,
): Prompts<N> {
  const read = (name: string, lang: Lang): string => {
    const file = new URL(`${game}/${name}.${lang}.txt`, dir);
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      throw new Error(`prompt file ${game}/${name}.${lang}.txt is missing`);
    }
    // Written on Windows or not, a prompt reads the same.
    text = text.replace(/\r\n/g, '\n').trim();
    if (text === '') throw new Error(`prompt file ${game}/${name}.${lang}.txt is empty`);
    return text;
  };
  return Object.fromEntries(
    names.map((name) => [name, {zh: read(name, 'zh'), en: read(name, 'en')}]),
  ) as Record<N, Record<Lang, string>>;
}
