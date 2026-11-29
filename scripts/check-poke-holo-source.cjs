const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const postcss = require('postcss');

const root = path.resolve(__dirname, '../public/vendor/poke-holo');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
assert.equal(manifest.commit, 'acb1197633e749a1fba4412231db2f6581586d00');
for (const file of manifest.files)
  assert.equal(hash(fs.readFileSync(path.join(root, file.local))), file.sha256, file.local);
const css = fs.readFileSync(path.join(root, manifest.generated.local), 'utf8');
assert.equal(hash(css), manifest.generated.sha256, 'generated CSS provenance');
const rebased = value => value.replaceAll('/img/', '/vendor/poke-holo/img/');
const declarations = source => {
  const values = [];
  postcss.parse(source).walkDecls(declaration => values.push([declaration.prop, declaration.value, declaration.important]));
  return values;
};
const original = manifest.files.filter(file => file.upstream.endsWith('.css'))
  .map(file => fs.readFileSync(path.join(root, file.local), 'utf8')).join('\n');
assert.deepEqual(declarations(css), declarations(rebased(original)), 'all original layer/preset declarations retained in order');
postcss.parse(css).walkRules(rule => {
  if (rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
  for (const selector of rule.selectors) assert.ok(selector.includes('.poke-holo'), 'unscoped selector: ' + selector);
});
assert.ok(!css.includes(':root'), 'upstream variables stay local to the detail card');
for (const match of css.matchAll(/url\(["']?(\/vendor\/poke-holo\/img\/[^)"']+)["']?\)/g))
  assert.ok(fs.existsSync(path.resolve(__dirname, '../public', '.' + match[1])), match[1]);
assert.ok(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').includes('Copyright (C) 2022 Simon Goellner'));
console.log('Poke-Holo provenance passed: pinned source, exact originals/assets/license, all declarations retained, scoped selectors and local URLs.');
