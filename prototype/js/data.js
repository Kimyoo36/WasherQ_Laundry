/* Smart Laundry System — data model, constants, seeded history.
   Uses a seeded PRNG so the demo dashboard is stable across reloads. */

const SLS = (function () {
  'use strict';

  const MIN = 60; // seconds per simulated minute
  const CONSTANTS = {
    WASHER_COUNT: 5,
    DRYER_COUNT: 5,
    WASHER_CYCLE_MIN: 45,
    DRYER_CYCLE_MIN: 35,
    HOLD_MIN: 15,            // reserved hold
    COLLECT_GRACE_MIN: 20,   // late-collection penalty window
    PENALTY_RM: 1,
    VOUCHER_EVERY: 10,       // RM1 voucher per 10 uses
    FEE_WASH_RM: 3,
    FEE_DRY_RM: 2,
  };

  // seeded PRNG (mulberry32)
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const rand = rng(20261203);

  function makeMachines() {
    const machines = [];
    for (let i = 1; i <= CONSTANTS.WASHER_COUNT; i++) {
      machines.push({
        id: 'W' + i, type: 'washer', name: 'Washer ' + i,
        status: 'available',      // available|reserved|inuse|finished|ooo|unknown
        userId: null, holdUntil: 0, cycleEndsAt: 0, cycleStartedAt: 0, cycleTotal: 0,
        finishedAt: 0, penaltyDeadline: 0, penaltyCharged: false,
        fault: null, offlineSince: 0,
      });
    }
    for (let i = 1; i <= CONSTANTS.DRYER_COUNT; i++) {
      machines.push({
        id: 'D' + i, type: 'dryer', name: 'Dryer ' + i,
        status: 'available',
        userId: null, holdUntil: 0, cycleEndsAt: 0, cycleStartedAt: 0, cycleTotal: 0,
        finishedAt: 0, penaltyDeadline: 0, penaltyCharged: false,
        fault: null, offlineSince: 0,
      });
    }
    return machines;
  }

  // ---- seeded history for the owner dashboard (14 days back) ----
  // t is on the sim timeline: t = 0 is "now" at boot (2026-12-03 10:00).
  // epoch maps timeline t to real datetimes: displayDate = new Date((epoch + t) * 1000).
  function seedHistory(nowSec, epoch) {
    const events = [];     // {t, type, machineType, machineId, userId, amount, note}
    const faults = [];     // {id, machineId, reportedAt, description, status, resolvedAt}
    const DAY = 86400;
    const H0 = 10 * 3600;                       // "now" is 10:00, so today's midnight is t = -H0

    // busier at some hours of day; campus rhythm
    const busyHour = h => {
      const morning = Math.exp(-Math.pow(h - 11, 2) / 8);
      const evening = Math.exp(-Math.pow(h - 20, 2) / 8) * 1.15;
      return Math.max(0, morning + evening);
    };

    let evId = 0, faultId = 0;
    const userIds = [];
    for (let i = 1; i <= 24; i++) userIds.push('S' + String(i).padStart(2, '0'));

    let usesByDayHour = {};   // key 'dayIdx,hour' -> count; dayIdx 0 = today, negative = past
    const dayIdx = t => Math.floor((t + H0) / DAY);

    for (let a = 0; a <= 13; a++) {             // days ago
      const dayStart = -H0 - a * DAY;           // midnight of that display day
      const dow = new Date((epoch + dayStart) * 1000).getDay();
      const weekday = (dow === 5 || dow === 6) ? 0.55 : 1;   // quieter weekends
      for (let h = 8; h <= 22; h++) {
        const hourStart = dayStart + h * 3600;
        if (hourStart > nowSec - 600) continue; // don't seed the future
        const intensity = busyHour(h) * weekday;
        const nWash = Math.round(intensity * (3 + rand() * 3));
        const nDry = Math.round(intensity * (2 + rand() * 3));
        const di = dayIdx(hourStart);
        usesByDayHour[di + ',' + h] = nWash + nDry;
        for (let k = 0; k < nWash; k++) {
          const uid = userIds[Math.floor(rand() * userIds.length)];
          const t = hourStart + Math.floor(rand() * 3600);
          events.push({ id: ++evId, t, type: 'wash', machineType: 'washer', machineId: 'W' + (1 + Math.floor(rand() * 5)), userId: uid, amount: CONSTANTS.FEE_WASH_RM, note: '' });
          if (rand() < 0.11) {
            events.push({ id: ++evId, t: t + 3200, type: 'penalty', machineType: 'washer', machineId: 'W1', userId: uid, amount: CONSTANTS.PENALTY_RM, note: 'late collection' });
          }
          if (rand() < 0.1) {
            events.push({ id: ++evId, t: t + 600, type: 'voucher', machineType: 'washer', machineId: 'W1', userId: uid, amount: 1, note: '10th use' });
          }
        }
        for (let k = 0; k < nDry; k++) {
          const uid = userIds[Math.floor(rand() * userIds.length)];
          const t = hourStart + Math.floor(rand() * 3600);
          events.push({ id: ++evId, t, type: 'dry', machineType: 'dryer', machineId: 'D' + (1 + Math.floor(rand() * 5)), userId: uid, amount: CONSTANTS.FEE_DRY_RM, note: '' });
          if (rand() < 0.06) {
            events.push({ id: ++evId, t: t + 2400, type: 'penalty', machineType: 'dryer', machineId: 'D1', userId: uid, amount: CONSTANTS.PENALTY_RM, note: 'late collection' });
          }
        }
      }
    }

    // a few faults across the fortnight (times on the same timeline)
    const faultSpecs = [
      { ago: 12, mid: 'W3', desc: 'Door latch not locking' },
      { ago: 9,  mid: 'D2', desc: 'Heating element slow' },
      { ago: 6,  mid: 'W1', desc: 'Drain pump leaking' },
      { ago: 3,  mid: 'D5', desc: 'Coin slot sensor stuck' },
      { ago: 1,  mid: 'W4', desc: 'Vibration during spin' },
    ];
    for (const f of faultSpecs) {
      const reportedAt = -H0 - f.ago * DAY + Math.floor(rand() * 6 + 9) * 3600;
      if (reportedAt > nowSec) continue;
      const resolved = f.ago > 1 && rand() < 0.8;
      faults.push({
        id: ++faultId, machineId: f.mid, reportedAt,
        description: f.desc,
        status: resolved ? 'resolved' : 'open',
        resolvedAt: resolved ? reportedAt + Math.floor(rand() * 20 + 3) * 3600 : null,
      });
    }

    events.sort((a, b) => a.t - b.t);
    return { events, faults, usesByDayHour };
  }

  const CURRENT_USER = { id: 'S01', name: 'Aisyah', voucherCount: 0, usesToNextVoucher: 4 };

  return {
    MIN, CONSTANTS, rand, makeMachines, seedHistory, CURRENT_USER,
    FEE: { washer: CONSTANTS.FEE_WASH_RM, dryer: CONSTANTS.FEE_DRY_RM },
  };
})();
