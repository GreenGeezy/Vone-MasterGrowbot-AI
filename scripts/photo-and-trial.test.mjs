import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const load = (file, modules = {}, extra = {}) => {
  const out = {}; const code = ts.transpileModule(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText.replaceAll('import.meta', '({env:{}})');
  new Function('require', 'exports', ...Object.keys(extra), code)(name => modules[Object.keys(modules).find(key => name.includes(key))] || {}, out, ...Object.values(extra)); return out;
};
const page = ({ width, height, result, broken }) => {
  const drawn = [];
  class Image { set src(_) { setTimeout(() => broken ? this.onerror() : (this.naturalWidth = width, this.naturalHeight = height, this.onload())); } }
  const document = { createElement: () => { const canvas = { getContext: () => ({ fillRect() {}, drawImage: () => drawn.push([canvas.width, canvas.height]) }), toDataURL: () => result }; return canvas; } };
  return { drawn, ...load('services/photoSize.ts', {}, { Image, document }) };
};
const big = 'data:image/jpeg;base64,' + 'A'.repeat(9_000_000);

test('a full-size phone photo is reduced to 1440 px and keeps its shape', async () => {
  const p = page({ width: 3024, height: 4032, result: 'data:image/jpeg;base64,small' });
  assert.equal(await p.fitPhoto(big), 'data:image/jpeg;base64,small');
  assert.deepEqual(p.drawn, [[1080, 1440]]);
});
test('small photos, other files and photos that cannot be opened are sent as they are', async () => {
  const p = page({ width: 900, height: 900, result: 'data:image/jpeg;base64,small' });
  const small = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(await p.fitPhoto(small), small);
  assert.equal(p.drawn.length, 0);
  assert.equal(await page({ broken: true }).fitPhoto(big), big);
  assert.equal(await page({ width: 3000, height: 3000, result: 'data:,' }).fitPhoto(big), big);
});
test('a small photo that carries its location is redrawn without it, and never sent as it was', async () => {
  const p = page({ width: 1080, height: 1440, result: 'data:image/jpeg;base64,' + 'B'.repeat(40_000) });
  const marked = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 40]), Buffer.from('Exif\0\0MM GPS'), Buffer.alloc(3000, 1)]).toString('base64');
  assert.match(await p.fitPhoto(marked), /B{100}/);
  assert.deepEqual(p.drawn, [[1080, 1440]]);
});
test('every photo picker asks the phone for a reduced photo', () => {
  for (const file of ['screens/Diagnose.tsx', 'screens/FirstCheck.tsx', 'screens/Chat.tsx', 'components/NoteCreator.tsx', 'screens/StrainSearch.tsx']) {
    const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.equal(source.split('Camera.getPhoto(').length, source.split('...PHOTO_SETTINGS').length, file);
  }
});
const offer = load('services/trialOffer.ts', { appInitializer: { withTimeout: work => work } });
const store = answers => { let asked = 0; return { asked: () => asked, checkTrialOrIntroductoryPriceEligibility: async () => ({ yearly: { status: answers[Math.min(asked++, answers.length - 1)] } }) }; };
test('an unanswered trial check is asked again, and a clear answer is used at once', async () => {
  const late = store([0, 2]); assert.deepEqual(await offer.trialStatuses(late, ['yearly']), { yearly: 2 }); assert.equal(late.asked(), 2);
  const used = store([1]); assert.deepEqual(await offer.trialStatuses(used, ['yearly']), { yearly: 1 }); assert.equal(used.asked(), 1);
  const never = store([0]); assert.deepEqual(await offer.trialStatuses(never, ['yearly']), { yearly: 0 }); assert.equal(never.asked(), 3);
  assert.deepEqual(await offer.trialStatuses(used, []), {});
});
test('the price is always written larger than the trial on the paywall', () => {
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const size = rule => Number(new RegExp(rule + ' \\{[^}]*font-size:([.\\d]+)rem').exec(css)[1]);
  assert.ok(size('\\.paywall-price strong') > 1 && size('\\.paywall-price strong') > size('\\.paywall-price'));
});
