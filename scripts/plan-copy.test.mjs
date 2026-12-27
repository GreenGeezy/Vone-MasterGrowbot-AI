import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('../services/planCopy.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { planBenefit, trialDuration, proPurchaseLabel, monthlyEquivalent } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

test('Pro CTA promises a trial only for verified eligibility and a valid free offer', () => {
  const intro = {price:0, period:'P3D'};
  assert.equal(proPurchaseLabel(true,intro),'Start My 3-Day Free Trial');
  assert.equal(proPurchaseLabel(false,intro),'Start Growing with Pro');
  assert.equal(proPurchaseLabel(true,{...intro,price:1}),'Start Growing with Pro');
  assert.equal(proPurchaseLabel(true,{price:0}),'Start Growing with Pro');
  assert.equal(proPurchaseLabel(true,null),'Start Growing with Pro');
  assert.equal(proPurchaseLabel(true,{price:0,period:'P1W'}),'Start My 1-Week Free Trial');
});

test('annual comparison uses actual numeric price and preserves currency', () => {
  assert.match(planBenefit('annual', { price: 99.99, currencyCode: 'USD', priceString: '$99.99' }), /\$1\.92\/week/);
  assert.match(planBenefit('annual', { price: 199, currencyCode: 'USD', priceString: '$199.00' }), /\$3\.83\/week/);
});
test('yearly Premium shows its monthly equivalent only with a real store price', () => {
  assert.equal(monthlyEquivalent({ price: 199, currencyCode: 'USD', priceString: '$199.00' }), 'About $16.58 a month');
  assert.equal(monthlyEquivalent({ priceString: '$199.00' }), null);
});
test('missing store price suppresses the weekly equivalent', () => {
  assert.equal(planBenefit('annual', { priceString: '$99.99' }), 'Support your full grow cycle');
  assert.equal(planBenefit('weekly', { priceString: '$7.99' }), 'Pay week by week');
});
test('trial duration comes only from store introductory offer data', () => {
  assert.equal(trialDuration({ periodUnit: 'DAY', periodNumberOfUnits: 7 }), '7 days');
  assert.equal(trialDuration({ period: 'P1W' }), '1 week');
  assert.equal(trialDuration(undefined), null);
});
