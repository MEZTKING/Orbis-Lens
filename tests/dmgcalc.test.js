const test = require('node:test');
const assert = require('node:assert');
const D = require('../js/dmgcalc.js');

test('E7DmgCalc calculates skill damage, penetration, buffs, mitigation, and defense curve', () => {
  const base = D.calculate({ atk: 4000, chd: 300, atkRate: 1.0, pow: 1.0, enhance: 1.3, targetDef: 1500, targetHp: 18000 });
  const withAtkBuff = D.calculate({ atk: 4000, chd: 300, atkRate: 1.0, pow: 1.0, enhance: 1.3, atkBuff: 'atk', targetDef: 1500, targetHp: 18000 });
  const withPen = D.calculate({ atk: 4000, chd: 300, atkRate: 1.0, pow: 1.0, enhance: 1.3, pen: 0.5, penSet: true, single: true, targetDef: 1500, targetHp: 18000 });
  const withAurius = D.calculate({ atk: 4000, chd: 300, atkRate: 1.0, pow: 1.0, enhance: 1.3, mitigationPct: 20, targetDef: 1500, targetHp: 18000 });

  assert.ok(base.crit > base.normal && base.normal > base.miss);
  assert.ok(withAtkBuff.crit > base.crit * 1.45, 'Attack buff increases damage ~50%');
  assert.ok(withPen.crit > base.crit * 1.5, 'Penetration + Pen set significantly raises damage');
  assert.strictEqual(withPen.totalPenPct, 58, '50% skill pen + 15% pen set combine multiplicatively to 57.5% -> 58%');
  assert.ok(withAurius.crit < base.crit, 'Aurius mitigation reduces damage');
  assert.strictEqual(base.defCurve.length, 7);
  assert.ok(base.defCurve[0].crit > base.defCurve[6].crit, 'Lower defense takes more damage');
});

test('E7DmgCalc hero presets and DEF/HP scaling work', () => {
  const lhc = D.presetFor('Lionheart Cermia');
  assert.ok(lhc && lhc.skills[0].defScale > 1);
  const dmgLowDef = D.skillScoreForStats({ atk: 1500, def: 1500, hp: 14000, spd: 180, chc: 100, chd: 260, sets: [] }, 'Lionheart Cermia');
  const dmgHighDef = D.skillScoreForStats({ atk: 1500, def: 2300, hp: 14000, spd: 180, chc: 100, chd: 260, sets: [] }, 'Lionheart Cermia');
  assert.ok(dmgHighDef > dmgLowDef * 1.35, 'DEF scaling increases Lionheart Cermia damage');
});

test('E7DmgCalc speedSolver handles 5% CR RNG outspeed, speed-tuning follow-up, and CR cut', () => {
  const s = D.speedSolver({ mySpeed: 300, enemySpeed: 280, enemyCr: 85, crRng: 5 });
  assert.strictEqual(s.safeOutspeed, Math.ceil(280 / 0.95)); // 295
  assert.strictEqual(s.safeFollow, Math.floor(300 * 0.95)); // 285
  assert.ok(s.enemyMin > 230 && s.enemyMax > s.enemyMin);
  const cut = D.speedSolver({ enemySpeed: 250, myCr: 70, myPush: 15, enemyCr: 80, crRng: 5 });
  // myRem = 15, enemyRem = 20 => 250 * 15 / 20 = 188
  assert.strictEqual(cut.cutSpeed, 188);
});
