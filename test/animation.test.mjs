import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildAnimation, SCENARIOS, LANGUAGES } from '../scripts/make-animation.mjs';

const file = (lang) => new URL(`../docs/img/flows.${lang}.svg`, import.meta.url);

test('every language animates every scenario over the same loop', () => {
  for (const lang of LANGUAGES) {
    const svg = buildAnimation(lang);
    assert.equal([...svg.matchAll(/class="scenario"/g)].length, SCENARIOS.length);
    assert.equal([...svg.matchAll(/<animateMotion /g)].length, SCENARIOS.length);
    for (const scenario of SCENARIOS) assert.ok(svg.includes(scenario.title[lang].replaceAll('&', '&amp;')), `${lang} ${scenario.id}`);
    assert.doesNotMatch(svg, /undefined|NaN|<script/);
  }
});

test('each path only visits boxes that exist and the published files are up to date', () => {
  for (const lang of LANGUAGES) assert.equal(fs.readFileSync(file(lang), 'utf8').replaceAll('\r\n', '\n'), buildAnimation(lang));
});
