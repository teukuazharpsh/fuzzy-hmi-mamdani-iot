import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_FUZZY_DEFINITION } from '../src/db/seed.js';
import { fuzzyDefinitionSchema } from '../src/fuzzy/schema.js';
import { evaluateMamdani, evaluateMembership } from '../src/fuzzy/engine.js';

describe('Mesin Fuzzy Mamdani & Validasi Definisi', () => {
  it('memvalidasi definisi seed versi 1 dengan zod', () => {
    const res = fuzzyDefinitionSchema.safeParse(INITIAL_FUZZY_DEFINITION);
    assert.equal(res.success, true);
  });

  it('menolak definisi dengan urutan titik menurun, di luar universe, atau aturan duplikat', () => {
    const badOrder = structuredClone(INITIAL_FUZZY_DEFINITION);
    badOrder.variables.suhu.sets.normal.points = [30, 24, 30, 36];
    assert.equal(fuzzyDefinitionSchema.safeParse(badOrder).success, false);

    const outOfUniverse = structuredClone(INITIAL_FUZZY_DEFINITION);
    outOfUniverse.variables.suhu.sets.panas.points = [29, 36, 40, 42];
    assert.equal(fuzzyDefinitionSchema.safeParse(outOfUniverse).success, false);

    const dupRule = structuredClone(INITIAL_FUZZY_DEFINITION);
    dupRule.rules[1] = { suhu: 'dingin', kelembapan: 'kering', output: 'rendah' };
    assert.equal(fuzzyDefinitionSchema.safeParse(dupRule).success, false);
  });

  it('menghitung derajat keanggotaan trapesium dan segitiga secara tepat', () => {
    // dingin: [20, 20, 22, 28]
    assert.equal(evaluateMembership(20, [20, 20, 22, 28]), 1);
    assert.equal(evaluateMembership(22, [20, 20, 22, 28]), 1);
    assert.equal(evaluateMembership(25, [20, 20, 22, 28]), 0.5);
    assert.equal(evaluateMembership(28, [20, 20, 22, 28]), 0);
    assert.equal(evaluateMembership(19, [20, 20, 22, 28]), 0);

    // normal: [24, 30, 30, 36]
    assert.equal(evaluateMembership(27, [24, 30, 30, 36]), 0.5);
    assert.equal(evaluateMembership(30, [24, 30, 30, 36]), 1);
  });

  it('menghitung centroid titik uji manual (suhu=28.5, kelembapan=60 -> tepat sedang = 50)', () => {
    const res = evaluateMamdani(INITIAL_FUZZY_DEFINITION, 28.5, 60);
    assert.equal(res.allZero, false);
    assert.equal(res.membership.suhu.normal, 0.75);
    assert.equal(res.membership.suhu.dingin, 0);
    assert.equal(res.membership.suhu.panas, 0);
    assert.equal(res.membership.kelembapan.normal, 1);

    // Hanya aturan (normal, normal -> sedang) yang menyala dengan strength 0.75
    const activeRules = res.firing.filter((r) => r.strength > 0);
    assert.equal(activeRules.length, 1);
    assert.equal(activeRules[0].output, 'sedang');
    assert.equal(activeRules[0].strength, 0.75);

    // Segitiga simetris terpotong [25, 50, 50, 75] berpusat di 50
    assert.equal(res.centroid, 50);
    assert.equal(res.output, 50);
  });

  it('menghitung titik uji campuran (suhu=26, kelembapan=70)', () => {
    // suhu=26: dingin=(28-26)/6=0.3333, normal=(26-24)/6=0.3333
    // kelembapan=70: normal=(80-70)/20=0.5, lembap=(70-60)/20=0.5
    const res = evaluateMamdani(INITIAL_FUZZY_DEFINITION, 26, 70);
    assert.equal(res.allZero, false);
    assert.ok(Math.abs(res.membership.suhu.dingin - 0.3333) < 0.001);
    assert.ok(Math.abs(res.membership.suhu.normal - 0.3333) < 0.001);
    assert.equal(res.membership.kelembapan.normal, 0.5);
    assert.equal(res.membership.kelembapan.lembap, 0.5);
    assert.ok(res.output > 40 && res.output < 75);
  });

  it('menangani kasus tepi: nilai di luar universe (semua derajat nol)', () => {
    const res = evaluateMamdani(INITIAL_FUZZY_DEFINITION, 10, 60);
    assert.equal(res.allZero, true);
    assert.equal(res.output, 0);
    assert.equal(res.centroid, 0);
    assert.ok(res.firing.every((r) => r.strength === 0));
  });
});
