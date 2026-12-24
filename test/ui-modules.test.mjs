import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The page modules run only in a browser, so a mistake there stays hidden from the other tests.
const folder = new URL('../public/', import.meta.url);
const files = fs.readdirSync(folder).filter((name) => name.endsWith('.js'));

test('every page module parses', async () => {
  for (const name of files) {
    // Importing runs the module; those that only declare functions are safe, the others need the page.
    const source = fs.readFileSync(new URL(name, folder), 'utf8');
    // Module-only syntax is neutralised before the parse: static imports, export keywords and import.meta.
    const parsable = source
      .replace(/^\s*import .*$/gm, '')
      .replace(/\bexport\s+(async\s+)?(function|const|let|class)/g, '$1$2')
      .replace(/^\s*export \{.*$/gm, '')
      .replace(/\bimport\.meta\.url\b/g, "'file:///module.js'");
    assert.doesNotThrow(() => new Function(parsable), name);
  }
});

test('a name imported by a module is not declared again in it', () => {
  for (const name of files) {
    const source = fs.readFileSync(new URL(name, folder), 'utf8');
    const imported = [...source.matchAll(/import \{([^}]+)\} from/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(' as ').pop()));
    for (const symbol of imported) {
      assert.doesNotMatch(source, new RegExp(`\\b(const|let|var|function)\\s+${symbol}\\b`), `${name} imports ${symbol} and declares it again`);
    }
  }
});

test('every module that the page loads is served by the server', () => {
  const server = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  for (const name of files) assert.ok(server.includes(`'/${name}'`), `${name} has no route in server.mjs`);
});
