const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const moduleResult = { exports: {} };
const source = fs.readFileSync('frontend/components/pokeHoloMath.ts', 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022 } }).outputText, { module: moduleResult, exports: moduleResult.exports });
const { automaticHoloPreset, pointerTargets, createSpring, targetSpring, tickSpring, HOLO_PRESETS } = moduleResult.exports;
const fixture = { name: 'Charizard', rarity: '', number: '1', variants: [] };
const preset = (changes, variant = '') => automaticHoloPreset({ ...fixture, ...changes }, variant).id;
assert.equal(preset({ rarity: 'Rare Holo' }), 'holo');
assert.equal(preset({ rarity: 'Rare Holo Cosmos' }), 'cosmos');
for (const rarity of ['Common', 'Uncommon', 'Secret Rare', 'Rare Secret', 'Hyper Rare', 'Ultra Rare', 'Rare Ultra', 'Rare', ''])
  assert.equal(preset({ rarity }), 'neutral', 'generic rarity cannot establish Cosmos, Gold or Full Art');
assert.equal(preset({ rarity: 'Rare Holo', variants: [{ id: 'vendor-variant', label: 'Reverse Holo' }] }, 'vendor-variant'), 'reverse');
assert.equal(preset({ rarity: 'Rare Holo' }, 'normal'), 'neutral');
assert.equal(preset({ rarity: 'Rare Holo' }, 'NM'), 'holo', 'condition does not establish another foil');
assert.equal(preset({ rarity: 'Rare' }, 'gold'), 'gold');
assert.equal(preset({ name: 'Charizard VMAX' }), 'vmax');
assert.equal(preset({ name: 'Charizard ex' }), 'neutral', 'ex is not V');
assert.equal(preset({ name: 'Pikachu V', number: 'TG16' }), 'gallery-v');
for (const rarity of ['Illustration Rare', 'Art Rare (AR)', 'Character Rare (CHR)'])
  assert.equal(preset({ rarity }, 'holo'), 'gallery-holo', rarity + ' uses the whole-card illustration effect');
for (const rarity of ['Special Illustration Rare', 'Special Art Rare (SAR)', 'Rare Holo V Full Art']) {
  assert.equal(preset({ rarity, category: 'Pokemon' }, 'holo'), 'full-art');
  assert.equal(preset({ rarity, category: 'trainer' }, 'holo'), 'trainer');
}
assert.equal(preset({ rarity: 'Holo Rare' }, 'holo'), 'holo');
for (const rarity of ['Ultra Rare', 'Rare Ultra', 'Secret Rare', 'Hyper Rare', 'Promo', ''])
  assert.equal(preset({ rarity, name: 'Charizard ex' }, 'holo'), 'neutral', rarity + ' cannot establish a regular artwork window');
assert.equal(preset({ rarity: 'Illustration Rare' }, 'normal'), 'neutral');
assert.equal(preset({ rarity: 'Special Illustration Rare', category: 'Trainer' }, 'reverse-holo'), 'reverse');
assert.equal(new Set(HOLO_PRESETS.map(value => value.id)).size, HOLO_PRESETS.length);
assert.deepEqual(JSON.parse(JSON.stringify(pointerTargets(50, 50))), { rotate: [0, 0], glare: [50, 50, 1], background: [50, 50] });
assert.deepEqual(JSON.parse(JSON.stringify(pointerTargets(120, -10))), { rotate: [-14.286, -14.286], glare: [100, 0, 1], background: [63, 33] });
const spring = createSpring([0]);
targetSpring(spring, [100], 0);
tickSpring(spring, 1000 / 60);
assert.ok(Math.abs(spring.value[0] - 6.6) < 1e-10, 'original Svelte stiffness/damping integration');
for (let frame = 2; frame <= 500; frame++) tickSpring(spring, frame * 1000 / 60);
assert.equal(spring.value[0], 100);
assert.equal(spring.active, false);
targetSpring(spring, [0], 10000, true);
tickSpring(spring, 10000 + 1000 / 60);
assert.equal(spring.mass, 1 / 60, 'soft:1 recovers inverse mass over sixty frames');
for (let frame = 2; frame <= 2000; frame++) tickSpring(spring, 10000 + frame * 1000 / 60);
assert.equal(spring.value[0], 0);
assert.equal(spring.active, false);
const delayed = createSpring([0]);
targetSpring(delayed, [10], 0);
tickSpring(delayed, 60000);
assert.ok(delayed.value[0] > 0 && delayed.value[0] < 10, 'a stalled frame cannot fling the card outside its target');
for (let frame = 1; frame <= 500; frame++) tickSpring(delayed, 60000 + frame * 1000 / 60);
assert.equal(delayed.value[0], 10);
assert.equal(delayed.active, false);
console.log('Poke-Holo checks passed: conservative presets, original pointer math and Svelte 3.52 spring/soft return.');
