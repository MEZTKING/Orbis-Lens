//! Orbis Lens — Rust/WebAssembly 6-slot gear optimizer core (DEVLOG #157).
//!
//! Zero external dependencies; compiles to a tiny standalone `gearopt.wasm` loaded by `js/gearauto.js`.
//! Matches `js/gearauto.js` (`calc`, all 6 scoring modes including Roster Board priority order and
//! `E7DmgCalc` skill damage, min/max ceilings, strict mode, set requirements, own-item keep bonus,
//! and pre-modded candidate vectors) with native speed and branch-and-bound set pruning.

const MAX_PER_SLOT: usize = 64;
const ITEM_STRIDE: usize = 16; // 11 stats + set_id + own + 3 pad
const MAX_SETS: usize = 32;
const MAX_TOP: usize = 32;
const OUT_HEADER: usize = 4; // count, exact, tried, reserved
const OUT_STRIDE: usize = 20; // 6 indices + 8 stats + score + own + miss + 3 pad

static mut ITEMS: [f64; 6 * MAX_PER_SLOT * ITEM_STRIDE] = [0.0; 6 * MAX_PER_SLOT * ITEM_STRIDE];
static mut CFG: [f64; 128] = [0.0; 128];
static mut OUT: [f64; OUT_HEADER + MAX_TOP * OUT_STRIDE] = [0.0; OUT_HEADER + MAX_TOP * OUT_STRIDE];

#[inline(always)]
fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

#[derive(Clone, Copy)]
struct Entry {
    idx: [u8; 6],
    stats: [f64; 8], // atk, hp, def, spd, chc, chd, eff, efr
    score: f64,
    own: f64,
    miss: f64,
}

impl Entry {
    const EMPTY: Self = Self {
        idx: [0; 6],
        stats: [0.0; 8],
        score: -1e300,
        own: 0.0,
        miss: 1e300,
    };
}

struct TopK {
    len: usize,
    cap: usize,
    data: [Entry; MAX_TOP],
}

impl TopK {
    fn new(cap: usize) -> Self {
        Self {
            len: 0,
            cap: cap.clamp(1, MAX_TOP),
            data: [Entry::EMPTY; MAX_TOP],
        }
    }

    #[inline(always)]
    fn push_best(&mut self, e: Entry) {
        if self.len == self.cap && e.score <= self.data[self.len - 1].score {
            return;
        }
        let mut pos = if self.len < self.cap {
            self.len += 1;
            self.len - 1
        } else {
            self.cap - 1
        };
        while pos > 0 && e.score > self.data[pos - 1].score {
            self.data[pos] = self.data[pos - 1];
            pos -= 1;
        }
        self.data[pos] = e;
    }

    #[inline(always)]
    fn push_near(&mut self, e: Entry) {
        if self.len == self.cap {
            let last = &self.data[self.len - 1];
            if e.miss > last.miss || (e.miss == last.miss && e.score <= last.score) {
                return;
            }
        }
        let mut pos = if self.len < self.cap {
            self.len += 1;
            self.len - 1
        } else {
            self.cap - 1
        };
        while pos > 0 {
            let prev = &self.data[pos - 1];
            let better = e.miss < prev.miss || (e.miss == prev.miss && e.score > prev.score);
            if !better {
                break;
            }
            self.data[pos] = self.data[pos - 1];
            pos -= 1;
        }
        self.data[pos] = e;
    }
}

struct SearchCtx {
    base_atk: f64,
    base_hp: f64,
    base_def: f64,
    base_spd: f64,
    base_chc: f64,
    base_chd: f64,
    base_eff: f64,
    base_efr: f64,
    slot_len: [usize; 6],
    min: [f64; 8],
    max: [f64; 8],
    has_min: bool,
    has_max: bool,
    req_sets: [(usize, u8); 6],
    req_len: usize,
    mode: u32,
    strict: bool,
    own_bonus: f64,
    order_mult: [f64; 8],
    order_cap: [f64; 8],
    // Special set IDs (u8::MAX if absent)
    s_atk: usize,
    s_hp: usize,
    s_war: usize,
    s_tor: usize,
    s_def: usize,
    s_spd: usize,
    s_rev: usize,
    s_rvs: usize,
    s_wk: usize,
    s_crit: usize,
    s_dest: usize,
    s_hit: usize,
    s_res: usize,
    s_pen: usize,
    // Skill damage parameters (mode == 5)
    sk_atk_rate: f64,
    sk_hp_scale: f64,
    sk_def_scale: f64,
    sk_spd_scale: f64,
    sk_spd_mult: f64,
    sk_pow: f64,
    sk_enhance: f64,
    sk_pen: f64,
    sk_single: bool,
    sk_no_crit: bool,
    sk_target_def: f64,
    // Mutable search state
    tried: u64,
    best: TopK,
    near: TopK,
}

impl SearchCtx {
    #[inline(always)]
    fn cnt(counts: &[u8; MAX_SETS], sid: usize) -> f64 {
        if sid < MAX_SETS {
            counts[sid] as f64
        } else {
            0.0
        }
    }

    #[inline(always)]
    fn pairs(counts: &[u8; MAX_SETS], sid: usize) -> f64 {
        if sid < MAX_SETS {
            (counts[sid] >> 1) as f64
        } else {
            0.0
        }
    }

    #[inline(always)]
    fn four(counts: &[u8; MAX_SETS], sid: usize) -> f64 {
        if sid < MAX_SETS {
            (counts[sid] >> 2) as f64
        } else {
            0.0
        }
    }

    #[inline(always)]
    fn eval_leaf(&mut self, g: &[f64; 11], counts: &[u8; MAX_SETS], chosen: &[u8; 6], own: f64) {
        self.tried += 1;

        let atk_raw = self.base_atk * (1.0 + g[1] * 0.01 + 0.45 * Self::four(counts, self.s_atk)) + g[0];
        let hp_raw = self.base_hp
            * (1.0
                + g[3] * 0.01
                + 0.2 * Self::pairs(counts, self.s_hp)
                + 0.2 * Self::four(counts, self.s_war)
                - 0.1 * Self::pairs(counts, self.s_tor))
            + g[2];
        let def_raw = self.base_def * (1.0 + g[5] * 0.01 + 0.2 * Self::pairs(counts, self.s_def)) + g[4];
        let spd_bonus = 0.25 * Self::four(counts, self.s_spd)
            + 0.12 * Self::four(counts, self.s_rev)
            + 0.15 * Self::four(counts, self.s_rvs)
            + 0.15 * Self::four(counts, self.s_wk);
        let spd = (self.base_spd * (1.0 + spd_bonus) + g[6] + 1e-6).floor();
        let chc = js_round(self.base_chc + g[7] + 12.0 * Self::pairs(counts, self.s_crit)).min(100.0);
        let chd = js_round(self.base_chd + g[8] + 60.0 * Self::four(counts, self.s_dest)).min(350.0);
        let eff = js_round(self.base_eff + g[9] + 20.0 * Self::pairs(counts, self.s_hit));
        let efr = js_round(self.base_efr + g[10] + 20.0 * Self::pairs(counts, self.s_res));

        let atk = js_round(atk_raw);
        let hp = js_round(hp_raw);
        let def = js_round(def_raw);
        let st = [atk, hp, def, spd, chc, chd, eff, efr];

        let mut miss = 0.0;
        if self.has_min {
            for k in 0..8 {
                let m = self.min[k];
                if m > 0.0 && st[k] < m {
                    miss += (m - st[k]) / m.max(1.0);
                }
            }
        }
        if self.has_max {
            for k in 0..8 {
                let m = self.max[k];
                if m > 0.0 && st[k] > m {
                    miss += (st[k] - m) / m.max(1.0);
                }
            }
        }

        if miss > 0.0 && (self.best.len > 0 || self.strict) {
            return;
        }

        let base_score = match self.mode {
            0 => {
                // damage
                atk * (1.0 + (chc.min(100.0) * 0.01) * (chd * 0.01 - 1.0))
            }
            1 => {
                // speed
                let d = atk * (1.0 + (chc.min(100.0) * 0.01) * (chd * 0.01 - 1.0));
                let e = hp * (1.0 + def / 300.0);
                spd * 1e6 + (d * e).sqrt()
            }
            2 => {
                // tank
                hp * (1.0 + def / 300.0)
            }
            3 => {
                // bruiser
                let d = atk * (1.0 + (chc.min(100.0) * 0.01) * (chd * 0.01 - 1.0));
                let e = hp * (1.0 + def / 300.0);
                (d * e).sqrt()
            }
            4 => {
                // roster board priority order
                let mut acc = 0.0;
                for k in 0..8 {
                    let mult = self.order_mult[k];
                    if mult > 0.0 {
                        let c = self.order_cap[k];
                        let v = if c > 0.0 && st[k] > c { c } else { st[k] };
                        acc += mult * v;
                    }
                }
                acc
            }
            5 => {
                // skill damage (E7DmgCalc.skillScoreForStats)
                let pen_set = self.sk_single && Self::cnt(counts, self.s_pen) >= 2.0;
                let tor_sets = Self::pairs(counts, self.s_tor).min(3.0);
                let mut dmg_mult = 1.0;
                if tor_sets > 0.0 {
                    dmg_mult *= 1.0 + 0.1 * tor_sets;
                }
                if self.sk_spd_mult > 0.0 {
                    dmg_mult *= 1.0 + spd * self.sk_spd_mult;
                }
                let total_pen = 1.0 - (1.0 - self.sk_pen) * if pen_set { 0.85 } else { 1.0 };
                let base_term = atk * self.sk_atk_rate
                    + hp * self.sk_hp_scale
                    + def * self.sk_def_scale
                    + spd * self.sk_spd_scale;
                let raw = base_term * 1.871 * self.sk_pow * self.sk_enhance * dmg_mult;
                let def_div = (self.sk_target_def * (1.0 - total_pen)) / 300.0 + 1.0;
                let normal = js_round(raw / def_div);
                let chd_clamped = chd.clamp(150.0, 350.0);
                let crit = if self.sk_no_crit {
                    normal
                } else {
                    js_round((raw / def_div) * (chd_clamped * 0.01))
                };
                let cc = if self.sk_no_crit {
                    1.0
                } else {
                    (chc * 0.01).clamp(0.0, 1.0)
                };
                js_round(cc * crit + (1.0 - cc) * normal)
            }
            _ => atk * (1.0 + (chc.min(100.0) * 0.01) * (chd * 0.01 - 1.0)),
        };

        let score = base_score + self.own_bonus * own;
        let entry = Entry {
            idx: *chosen,
            stats: st,
            score,
            own,
            miss,
        };
        if miss == 0.0 {
            self.best.push_best(entry);
        } else {
            self.near.push_near(entry);
        }
    }

    fn recurse(
        &mut self,
        slot: usize,
        items: &[f64],
        g: &mut [f64; 11],
        counts: &mut [u8; MAX_SETS],
        chosen: &mut [u8; 6],
        own: f64,
    ) {
        let rem = (6 - slot) as u8;
        // Prune dead branches when remaining slots cannot possibly satisfy required sets.
        if self.req_len > 0 {
            let mut deficit: u8 = 0;
            for r in 0..self.req_len {
                let (sid, need) = self.req_sets[r];
                let have = counts[sid];
                if have < need {
                    deficit += need - have;
                    if deficit > rem {
                        return;
                    }
                }
            }
        }
        if slot == 5 {
            let n = self.slot_len[5];
            let slot_base = 5 * MAX_PER_SLOT * ITEM_STRIDE;
            // Fast check if any single set still needs 2+ pieces (impossible with 1 slot left)
            let mut must_set: i32 = -1;
            for r in 0..self.req_len {
                let (sid, need) = self.req_sets[r];
                if counts[sid] < need {
                    if need - counts[sid] > 1 || must_set >= 0 {
                        return;
                    }
                    must_set = sid as i32;
                }
            }
            for i in 0..n {
                let off = slot_base + i * ITEM_STRIDE;
                let sid = items[off + 11] as i32;
                if must_set >= 0 && sid != must_set {
                    continue;
                }
                chosen[5] = i as u8;
                let leaf_g = [
                    g[0] + items[off],
                    g[1] + items[off + 1],
                    g[2] + items[off + 2],
                    g[3] + items[off + 3],
                    g[4] + items[off + 4],
                    g[5] + items[off + 5],
                    g[6] + items[off + 6],
                    g[7] + items[off + 7],
                    g[8] + items[off + 8],
                    g[9] + items[off + 9],
                    g[10] + items[off + 10],
                ];
                let valid_sid = sid >= 0 && (sid as usize) < MAX_SETS;
                if valid_sid {
                    counts[sid as usize] += 1;
                }
                self.eval_leaf(&leaf_g, counts, chosen, own + items[off + 12]);
                if valid_sid {
                    counts[sid as usize] -= 1;
                }
            }
            return;
        }
        let n = self.slot_len[slot];
        let slot_base = slot * MAX_PER_SLOT * ITEM_STRIDE;
        for i in 0..n {
            let off = slot_base + i * ITEM_STRIDE;
            chosen[slot] = i as u8;
            for k in 0..11 {
                g[k] += items[off + k];
            }
            let sid = items[off + 11] as i32;
            if sid >= 0 && (sid as usize) < MAX_SETS {
                counts[sid as usize] += 1;
            }
            let c_own = items[off + 12];
            self.recurse(slot + 1, items, g, counts, chosen, own + c_own);
            if sid >= 0 && (sid as usize) < MAX_SETS {
                counts[sid as usize] -= 1;
            }
            for k in 0..11 {
                g[k] -= items[off + k];
            }
        }
    }
}

pub fn run_optimize_slice(items: &[f64], cfg: &[f64], out: &mut [f64]) -> i32 {
    let mut slot_len = [0usize; 6];
    for s in 0..6 {
        slot_len[s] = (cfg[19 + s] as usize).clamp(0, MAX_PER_SLOT);
        if slot_len[s] == 0 {
            out[0] = 0.0;
            out[1] = 0.0;
            out[2] = 0.0;
            return 0;
        }
    }

    let mut min = [0.0; 8];
    let mut max = [0.0; 8];
    let mut has_min = false;
    let mut has_max = false;
    for k in 0..8 {
        min[k] = cfg[25 + k];
        max[k] = cfg[33 + k];
        if min[k] > 0.0 {
            has_min = true;
        }
        if max[k] > 0.0 {
            has_max = true;
        }
    }

    let mut req_sets = [(0usize, 0u8); 6];
    let mut req_len = 0usize;
    for s in 0..MAX_SETS {
        let need = cfg[41 + s] as u8;
        if need > 0 && req_len < 6 {
            req_sets[req_len] = (s, need);
            req_len += 1;
        }
    }

    let mut order_mult = [0.0; 8];
    let mut order_cap = [0.0; 8];
    for k in 0..8 {
        order_mult[k] = cfg[77 + k];
        order_cap[k] = cfg[85 + k];
    }

    let sid = |v: f64| -> usize {
        if v >= 0.0 && (v as usize) < MAX_SETS {
            v as usize
        } else {
            MAX_SETS
        }
    };

    let top = (cfg[75] as usize).clamp(1, MAX_TOP);
    let mut ctx = SearchCtx {
        base_atk: cfg[0],
        base_hp: cfg[1],
        base_def: cfg[2],
        base_spd: cfg[3],
        base_chc: cfg[4],
        base_chd: cfg[5],
        base_eff: cfg[6],
        base_efr: cfg[7],
        slot_len,
        min,
        max,
        has_min,
        has_max,
        req_sets,
        req_len,
        mode: cfg[73] as u32,
        strict: cfg[74] >= 0.5,
        own_bonus: cfg[76],
        order_mult,
        order_cap,
        s_atk: sid(cfg[93]),
        s_hp: sid(cfg[94]),
        s_war: sid(cfg[95]),
        s_tor: sid(cfg[96]),
        s_def: sid(cfg[97]),
        s_spd: sid(cfg[98]),
        s_rev: sid(cfg[99]),
        s_rvs: sid(cfg[100]),
        s_wk: sid(cfg[101]),
        s_crit: sid(cfg[102]),
        s_dest: sid(cfg[103]),
        s_hit: sid(cfg[104]),
        s_res: sid(cfg[105]),
        s_pen: sid(cfg[106]),
        sk_atk_rate: cfg[107],
        sk_hp_scale: cfg[108],
        sk_def_scale: cfg[109],
        sk_spd_scale: cfg[110],
        sk_spd_mult: cfg[111],
        sk_pow: if cfg[112] > 0.1 { cfg[112] } else { 1.0 },
        sk_enhance: if cfg[113] >= 1.0 { cfg[113] } else { 1.3 },
        sk_pen: cfg[114].clamp(0.0, 1.0),
        sk_single: cfg[115] >= 0.5,
        sk_no_crit: cfg[116] >= 0.5,
        sk_target_def: if cfg[117] > 0.0 { cfg[117] } else { 1400.0 },
        tried: 0,
        best: TopK::new(top),
        near: TopK::new(top),
    };

    let mut g = [0.0; 11];
    for k in 0..11 {
        g[k] = cfg[8 + k];
    }
    let mut counts = [0u8; MAX_SETS];
    let mut chosen = [0u8; 6];

    ctx.recurse(0, items, &mut g, &mut counts, &mut chosen, 0.0);

    let exact = ctx.best.len > 0;
    let list = if exact {
        &ctx.best
    } else if ctx.strict {
        out[0] = 0.0;
        out[1] = 0.0;
        out[2] = ctx.tried as f64;
        return 0;
    } else {
        &ctx.near
    };

    out[0] = list.len as f64;
    out[1] = if exact { 1.0 } else { 0.0 };
    out[2] = ctx.tried as f64;
    out[3] = 0.0;
    for i in 0..list.len {
        let e = &list.data[i];
        let o = OUT_HEADER + i * OUT_STRIDE;
        for s in 0..6 {
            out[o + s] = e.idx[s] as f64;
        }
        for k in 0..8 {
            out[o + 6 + k] = e.stats[k];
        }
        out[o + 14] = e.score;
        out[o + 15] = e.own;
        out[o + 16] = e.miss;
    }
    list.len as i32
}

#[no_mangle]
pub extern "C" fn get_items_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(ITEMS) as *mut f64
}

#[no_mangle]
pub extern "C" fn get_cfg_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(CFG) as *mut f64
}

#[no_mangle]
pub extern "C" fn get_out_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(OUT) as *mut f64
}

#[no_mangle]
pub extern "C" fn run_optimize() -> i32 {
    unsafe {
        let items = &*core::ptr::addr_of!(ITEMS);
        let cfg = &*core::ptr::addr_of!(CFG);
        let out = &mut *core::ptr::addr_of_mut!(OUT);
        run_optimize_slice(items, cfg, out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn optimizes_basic_damage_and_sets() {
        let mut items = vec![0.0; 6 * MAX_PER_SLOT * ITEM_STRIDE];
        let mut cfg = vec![0.0; 128];
        let mut out = vec![0.0; OUT_HEADER + MAX_TOP * OUT_STRIDE];

        // Base hero: 1000 atk, 6000 hp, 600 def, 100 spd, 15% cc, 150% cd
        cfg[0] = 1000.0;
        cfg[1] = 6000.0;
        cfg[2] = 600.0;
        cfg[3] = 100.0;
        cfg[4] = 15.0;
        cfg[5] = 150.0;
        // 2 items per slot
        for s in 0..6 {
            cfg[19 + s] = 2.0;
            // item 0: SpeedSet (id 3), +10 spd, +8 cc
            let o0 = s * MAX_PER_SLOT * ITEM_STRIDE;
            items[o0 + 6] = 10.0;
            items[o0 + 7] = 8.0;
            items[o0 + 11] = 3.0;
            // item 1: AttackSet (id 2), +20 atk%, +15 cd%
            let o1 = o0 + ITEM_STRIDE;
            items[o1 + 1] = 20.0;
            items[o1 + 8] = 15.0;
            items[o1 + 11] = 2.0;
        }
        // Set IDs
        for i in 93..107 {
            cfg[i] = -1.0;
        }
        cfg[93] = 2.0; // AttackSet
        cfg[98] = 3.0; // SpeedSet
        cfg[73] = 0.0; // damage
        cfg[75] = 3.0; // top 3

        let n = run_optimize_slice(&items, &cfg, &mut out);
        assert_eq!(n, 3);
        assert_eq!(out[1], 1.0); // exact
        assert_eq!(out[2], 64.0); // 2^6 combinations
        // Best damage picks AttackSet pieces
        assert!(out[OUT_HEADER + 6] >= 2600.0);
    }
}
