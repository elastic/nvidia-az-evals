// Validate the workload comparison against retained source measurements.
// The former user-count/GPU-scaling calculator has intentionally been retired.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { workloadAssessment } from '../src/nvidiaSizingMath.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const data = JSON.parse(readFileSync(path.join(root, 'nvidia/data/brief-data.json'), 'utf8'));
const profiles = data.profiles;
const base = workloadAssessment(profiles, 100, 20);
assert.deepEqual(base.rows.map((p) => p.id), ['ultra8', 'ultra8batch']);
assert.equal(base.rows[0].concurrency, 5);
assert.equal(base.rows[1].concurrency, 10);
assert.equal(base.matching.id, 'ultra8');
assert.equal(workloadAssessment(profiles, 120, 20).matching.id, 'ultra8batch');
assert.equal(workloadAssessment(profiles, 1000, 20).withinMeasuredEnvelope, false);
assert.equal(workloadAssessment(profiles, 0, 20).matching.id, 'ultra8');
for (const [demand, reserve] of [[-1, 20], [NaN, 20], [100, -1], [100, 51], [100, Infinity]]) {
  assert.equal(workloadAssessment(profiles, demand, reserve), null);
}
for (const p of base.rows) {
  assert.equal(p.observedPerHour, profiles.find((s) => s.id === p.id).rate * 60);
  assert.equal(p.comparisonBudget, p.observedPerHour * .8);
  for (const forbidden of ['users', 'hosts', 'servers', 'total_gpus', 'capacity']) assert.equal(Object.hasOwn(p, forbidden), false);
}
console.log('PASS: measured workload units, eight-GPU-only comparison, reserve, boundary/invalid inputs; no user, node or GPU-scaling output.');
