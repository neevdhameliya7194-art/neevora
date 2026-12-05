// A small cache kept in a JSON file in .cache/, for the shared core modules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.cache');

export function diskCache(name, delay = 1000) {
  const file = path.join(dir, name);
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    data = {};
  }
  let timer;
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data));
    }, delay);
  };
  return {
    get: (key) => data[key],
    set: (key, value) => {
      data[key] = value;
      persist();
    },
    all: () => data,
  };
}
