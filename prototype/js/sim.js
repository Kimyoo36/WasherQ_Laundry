/* Smart Laundry System — simulation engine.
   Virtual clock with speed control; machines follow:
   available -> reserved(15m hold) -> inuse(cycle) -> finished(collect window) -> available
   plus ooo (fault) and unknown (signal lost). Bot students act in the background
   so the live grid is alive; every action emits an event for the dashboard. */

const Sim = (function () {
  'use strict';

  const C = SLS.CONSTANTS;
  const MIN = SLS.MIN;

  // ---- state ----
  let nowSec = 0;                 // virtual seconds since boot; 0 = 2026-12-03 10:00
  let speed = 60;                 // 60x default: 1 real second = 1 virtual minute
  let timer = null;
  let listeners = [];

  // fixed demo epoch: timeline t=0 is 2026-12-03 10:00 local
  const EPOCH = new Date(2026, 11, 3, 10, 0, 0).getTime() / 1000;
  function toReal(t) { return EPOCH + t; }
  function displayDate(t) { return new Date(toReal(t) * 1000); }

  const state = {
    machines: [],
    queues: { washer: [], dryer: [] },   // {userId, name, joinedAt, notified}
    events: [],                          // live events (merged with seeded ones for dashboard)
    faults: [],
    usesByDayHour: {},                   // 'dayIdx,hh' -> count; dayIdx 0 = today
    historyStart: 0,                     // timeline t of "today 00:00" (negative)
    user: {
      id: 'S01', name: 'Aisyah',
      credits: 20, voucherCount: 0, usesToNextVoucher: 4, paidToday: 0,
      uses: 0, penalties: 0,
    },
    stats: { revenue: 0, penalties: 0, vouchers: 0 },
  };

  function now() { return nowSec; }

  function fmtClock() {
    return displayDate(nowSec).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function fmtDay() {
    return displayDate(nowSec).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  }

  // ---- events ----
  function log(type, machine, userId, amount, note) {
    const ev = {
      id: state.events.length ? state.events[state.events.length - 1].id + 1 : 1,
      t: nowSec, type, machineType: machine ? machine.type : null,
      machineId: machine ? machine.id : null, userId, amount: amount || 0, note: note || '',
    };
    state.events.push(ev);
    // heatmap bucket: day index relative to today's midnight, hour of day
    const d = displayDate(nowSec);
    const dayIdx = Math.floor((nowSec - state.historyStart) / 86400);
    const key = dayIdx + ',' + d.getHours();
    state.usesByDayHour[key] = (state.usesByDayHour[key] || 0) + 1;
    return ev;
  }

  // ---- helpers ----
  function machineById(id) { return state.machines.find(m => m.id === id); }
  function freeMachines(type) { return state.machines.filter(m => m.type === type && m.status === 'available'); }

  function cycleLen(type) { return (type === 'washer' ? C.WASHER_CYCLE_MIN : C.DRYER_CYCLE_MIN) * MIN; }

  function queuePosition(type, uid) {
    const q = state.queues[type];
    const i = q.findIndex(x => x.userId === uid);
    return i < 0 ? null : i;
  }

  // ---- bot students ----
  const BOT_NAMES = ['Farid', 'Mei Ling', 'Raj', 'Nurul', 'Ken', 'Aina', 'Wei Jian', 'Sara', 'Hafiz', 'Tara'];
  let botTick = 0;

  function botActions() {
    botTick++;
    // bots join queues when everything is busy
    ['washer', 'dryer'].forEach(type => {
      const q = state.queues[type];
      const anyBookable = freeMachines(type).length > 0 ||
        state.machines.some(m => m.type === type && (m.status === 'finished'));
      if (!anyBookable && q.length < 4 && SLS.rand() < 0.5) {
        const uid = 'B' + (1 + Math.floor(SLS.rand() * 10));
        if (!q.some(x => x.userId === uid)) {
          q.push({ userId: uid, name: BOT_NAMES[Number(uid.slice(1)) - 1], joinedAt: nowSec, notified: false });
          log('queue-join', null, uid, 0, type);
        }
      }
    });
    // bots occasionally take an available machine so the grid is alive
    ['washer', 'dryer'].forEach(type => {
      if (SLS.rand() < 0.25) {
        const free = freeMachines(type);
        if (free.length > 2) { // keep at least a couple free for the real user
          const m = free[Math.floor(SLS.rand() * free.length)];
          const uid = 'B' + (1 + Math.floor(SLS.rand() * 10));
          startCycle(m, uid);
        }
      }
    });
    // bots collect their finished laundry
    state.machines.forEach(m => {
      if (m.status === 'finished' && m.userId && m.userId.startsWith('B') && SLS.rand() < 0.35) {
        collectLaundry(m, m.userId);
      }
    });
  }

  // ---- machine transitions ----
  function reserve(machine, uid) {
    machine.status = 'reserved';
    machine.userId = uid;
    machine.holdUntil = nowSec + C.HOLD_MIN * MIN;
    log('reserve', machine, uid, 0, 'hold ' + C.HOLD_MIN + 'm');
    notify('state');
  }

  function cancelReserve(machine) {
    log('cancel', machine, machine.userId, 0, 'hold released');
    machine.status = 'available';
    machine.userId = null;
    notify('state');
  }

  function startCycle(machine, uid) {
    const total = cycleLen(machine.type);
    machine.status = 'inuse';
    machine.userId = uid;
    machine.cycleStartedAt = nowSec;
    machine.cycleTotal = total;
    machine.cycleEndsAt = nowSec + total;
    log(machine.type === 'washer' ? 'wash' : 'dry', machine, uid, SLS.FEE[machine.type], uid === state.user.id ? 'paid RM' + SLS.FEE[machine.type] : '');
    if (uid === state.user.id) {
      state.user.credits -= SLS.FEE[machine.type];
      state.user.uses++;
      state.user.usesToNextVoucher--;
      if (state.user.usesToNextVoucher <= 0) {
        state.user.usesToNextVoucher = C.VOUCHER_EVERY;
        state.user.voucherCount++;
        state.stats.vouchers++;
        log('voucher', machine, uid, 1, '10th use');
        App.toast('voucher', 'Voucher earned', 'You completed 10 uses — RM1 credit added to your account. 🎉');
      }
    }
    state.stats.revenue += SLS.FEE[machine.type];
    // pop the queue head if they were queued
    const q = state.queues[machine.type];
    if (q.length && q[0].userId === uid) q.shift();
    notify('state');
  }

  function finishCycle(machine) {
    machine.status = 'finished';
    machine.finishedAt = nowSec;
    machine.penaltyDeadline = nowSec + C.COLLECT_GRACE_MIN * MIN;
    machine.penaltyCharged = false;
    log('finish', machine, machine.userId, 0, 'cycle done');
    if (machine.userId === state.user.id) {
      App.toast('info', machine.name + ' is done', 'Your laundry is finished. Collect within 20 minutes to avoid the RM1 penalty.');
      App.popupCycleEnd(machine);
    }
    notify('state');
  }

  function collectLaundry(machine, uid) {
    const late = nowSec > machine.penaltyDeadline;
    if (late && !machine.penaltyCharged) {
      machine.penaltyCharged = true;
      log('penalty', machine, machine.userId, C.PENALTY_RM, 'late collection');
      state.stats.penalties += C.PENALTY_RM;
      if (machine.userId === state.user.id) {
        state.user.credits -= C.PENALTY_RM;
        state.user.penalties++;
        App.toast('error', 'RM1 penalty charged', machine.name + ': clothes were not collected within 20 minutes.');
      }
    } else if (!late) {
      log('collect', machine, machine.userId, 0, 'on time');
    }
    machine.status = 'available';
    machine.userId = null;
    notify('state');
  }

  function setFault(machine, desc) {
    const f = {
      id: state.faults.length ? Math.max(...state.faults.map(x => x.id)) + 1 : 1,
      machineId: machine.id, reportedAt: nowSec, description: desc,
      status: 'open', resolvedAt: null,
    };
    state.faults.push(f);
    machine.status = 'ooo';
    machine.fault = f.id;
    machine.userId = null;
    log('fault', machine, null, 0, desc);
    notify('state');
    return f;
  }

  function resolveFault(machine) {
    const f = state.faults.find(x => x.id === machine.fault);
    if (f) { f.status = 'resolved'; f.resolvedAt = nowSec; }
    machine.status = 'available';
    machine.fault = null;
    log('repair', machine, null, 0, 'fault resolved');
    notify('state');
  }

  function setUnknown(machine) {
    machine.status = 'unknown';
    machine.offlineSince = nowSec;
    log('offline', machine, null, 0, 'signal lost');
    notify('state');
  }

  function restoreUnknown(machine) {
    machine.status = 'available';
    machine.offlineSince = 0;
    log('online', machine, null, 0, 'signal restored');
    notify('state');
  }

  // ---- tick ----
  function tick() {
    nowSec++;

    // machine state transitions
    state.machines.forEach(m => {
      if (m.status === 'reserved' && nowSec >= m.holdUntil) {
        if (m.userId === state.user.id) {
          App.toast('warning', 'Hold expired', 'Your 15-minute hold on ' + m.name + ' was released.');
        }
        machine0(m);
      }
      if (m.status === 'inuse' && nowSec >= m.cycleEndsAt) finishCycle(m);
      if (m.status === 'finished' && nowSec > m.penaltyDeadline + 5 * MIN && m.userId && !m.userId.startsWith('B')) {
        // auto-charge penalty for the real user if still not collected (long after deadline)
        if (!m.penaltyCharged) {
          m.penaltyCharged = true;
          log('penalty', m, m.userId, C.PENALTY_RM, 'late collection');
          state.stats.penalties += C.PENALTY_RM;
          state.user.credits -= C.PENALTY_RM;
          state.user.penalties++;
          App.toast('error', 'RM1 penalty charged', m.name + ': not collected within 20 minutes.');
        }
      }
    });

    // queue: notify next person when a machine frees up
    ['washer', 'dryer'].forEach(type => {
      const q = state.queues[type];
      if (q.length && !q[0].notified) {
        const free = freeMachines(type);
        if (free.length) {
          q[0].notified = true;
          if (q[0].userId === state.user.id) {
            App.toast('info', 'Your turn — ' + free[0].name, 'A machine is free. Book it now; it will be held for 15 minutes.');
            App.popupYourTurn(free[0]);
          }
          notify('state');
        }
      }
    });

    if (botTick++ % 5 === 0) botActions();

    notify('clock');
  }

  function machine0(m) {
    m.status = 'available';
    m.userId = null; m.holdUntil = 0; m.cycleEndsAt = 0;
  }

  // ---- pub/sub ----
  function on(fn) { listeners.push(fn); }
  function notify(kind) { listeners.forEach(fn => fn(kind)); }

  // ---- init ----
  function init() {
    state.machines = SLS.makeMachines();
    // history is seeded "14 days back" from the virtual now
    nowSec = 14 * 86400 + 10 * 3600; // day 14 = today, 10:00
    state.historyStart = 0;
    const seeded = SLS.seedHistory(nowSec);
    state.events = seeded.events;
    state.faults = seeded.faults;
    state.usesByDayHour = seeded.usesByDayHour;

    // starting board: a realistic snapshot
    const w = state.machines.filter(m => m.type === 'washer');
    const d = state.machines.filter(m => m.type === 'dryer');
    startCycleSilent(w[0], 'B3');  // 12 min in
    startCycleSilent(w[1], 'B7', 30); // 30 min in
    startCycleSilent(w[2], 'B1', 5);
    startCycleSilent(d[0], 'B2', 18);
    startCycleSilent(d[1], 'B5', 33);
    finishSilent(d[2], 'B9', 8);   // finished 8 min ago, collect by +12
    setFault(w[3], 'Drain pump leaking');
    reserveSilent(d[3], 'B4');
    // W4? w[4] stays available; W4 is ooo (w[3]), so washers: 2 free (w[4]) ... w[4] only. Make queue.
    state.queues.washer.push({ userId: state.user.id, name: 'You', joinedAt: nowSec - 40, notified: true });

    // offline demo machine
    setUnknown(w[4]);

    // remap: W4 faulty from seed had fault; keep consistent names
    state.faults.forEach(f => { if (f.machineId === 'W4') f.machineId = 'W4'; });

    start(60);
    notify('state');
  }

  // silent variants for seeding the starting board (no toasts, backward-shifted times)
  function startCycleSilent(m, uid, minutesIn = 0) {
    const total = cycleLen(m.type);
    m.status = 'inuse'; m.userId = uid;
    m.cycleStartedAt = nowSec - minutesIn * MIN;
    m.cycleTotal = total;
    m.cycleEndsAt = nowSec - minutesIn * MIN + total;
  }
  function finishSilent(m, uid, minutesAgo = 0) {
    m.status = 'finished'; m.userId = uid;
    m.finishedAt = nowSec - minutesAgo * MIN;
    m.penaltyDeadline = nowSec - minutesAgo * MIN + C.COLLECT_GRACE_MIN * MIN;
    m.penaltyCharged = false;
  }
  function reserveSilent(m, uid) {
    m.status = 'reserved'; m.userId = uid;
    m.holdUntil = nowSec + 7 * MIN;
  }

  // ---- clock control ----
  function start(s) {
    if (s !== undefined) speed = s;
    clearInterval(timer);
    timer = setInterval(tick, Math.max(16, Math.round(1000 / speed)));
  }
  function setSpeed(s) { start(s); }

  return {
    state, init, on, now, start, setSpeed,
    get speed() { return speed; },
    fmtClock, fmtDay,
    machineById, freeMachines, cycleLen, queuePosition,
    reserve, cancelReserve, startCycle, collectLaundry, setFault, resolveFault, setUnknown, restoreUnknown,
  };
})();
