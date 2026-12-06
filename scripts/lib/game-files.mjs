import { closeSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const GAME_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Create a game entry only inside its content directory, without overwriting. */
export function createGameFile(contentDirectory, slug, contents) {
  if (typeof slug !== 'string' || !GAME_SLUG.test(slug)) {
    throw new TypeError('slug must contain lowercase letters, digits, and single hyphens only');
  }

  const directory = resolve(contentDirectory);
  const filePath = resolve(directory, `${slug}.md`);
  if (dirname(filePath) !== directory) throw new TypeError('game entry path escaped its content directory');

  const descriptor = openSync(filePath, 'wx');
  try {
    writeFileSync(descriptor, contents, 'utf8');
  } catch (error) {
    closeSync(descriptor);
    unlinkSync(filePath);
    throw error;
  }
  closeSync(descriptor);
  return filePath;
}
