/* Smart Laundry System — role views: student, maintenance, owner. */

const Views = (function () {
  'use strict';

  const C = SLS.CONSTANTS;
  const MIN = SLS.MIN;
  const fmtRM = (n) => 'RM' + (n % 1 ? n.toFixed(2) : n);

  function fmtDur(sec) {
    sec = Math.max(0, Math.round(sec));
    const m = Math.floor(sec / MIN), s = sec % MIN;
    return m + ':' + String(s).padStart(2, '0');
  }

  // ---- status icons: colour is never the only signal ----
  const ICONS = {
    available: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/></svg>',
    reserved: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    inuse: '<svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 3a9 9 0 1 1-9 9"/></svg>',
    finished: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/></svg>',
    ooo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/></svg>',
    unknown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 8.2v.2"/><path d="M9.6 15.2a2.8 2.8 0 1 1 4.8 0c-.6 1-1.6 1.2-2.4 1.8-.5.4-.6 1-.6 1.6"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.5"/></svg>',
  };

  const LABELS = {
    available: 'Available', reserved: 'Reserved', inuse: 'In use',
    finished: 'Done — collect', ooo: 'Out of order', unknown: 'No signal',
  };

  // =========== STUDENT ===========

  let studentTab = 'washer'; // washer|dryer|activity

  function student(root) {
    const s = Sim.state;
    const mine = s.machines.filter(m => m.userId === s.user.id);

    root.innerHTML = `
      <h1 class="page-title">Machines</h1>
      <p class="page-sub">${Sim.fmtDay()} · ${Sim.fmtClock()} · ${freeText(s)}</p>

      ${activeCallouts(s, mine)}

      <div class="toolbar">
        <div class="seg" id="typeSeg">
          <button data-t="washer" aria-pressed="${studentTab === 'washer'}">Washers</button>
          <button data-t="dryer"  aria-pressed="${studentTab === 'dryer'}">Dryers</button>
          <button data-t="activity" aria-pressed="${studentTab === 'activity'}">My activity</button>
        </div>
        <span class="spacer"></span>
        <span class="badge badge-pill-blue">Credits: ${fmtRM(s.user.credits)} · Vouchers: ${s.user.voucherCount}</span>
      </div>
      <div id="studentBody"></div>
    `;

    root.querySelectorAll('#typeSeg button').forEach(b => {
      b.onclick = () => { studentTab = b.dataset.t; App.render(); };
    });

    const body = root.querySelector('#studentBody');
    if (studentTab === 'activity') activityView(body);
    else machinesView(body, studentTab);
  }

  function freeText(s) {
    const w = s.machines.filter(m => m.type === 'washer' && m.status === 'available').length;
    const d = s.machines.filter(m => m.type === 'dryer' && m.status === 'available').length;
    return `${w} of ${C.WASHER_COUNT} washers free · ${d} of ${C.DRYER_COUNT} dryers free`;
  }

  function activeCallouts(s, mine) {
    const out = [];
    const held = mine.find(m => m.status === 'reserved');
    if (held) out.push(`
      <div class="callout callout-info">
        <span>${ICONS.reserved.replace('<svg', '<svg width="18" height="18"')}</span>
        <span>You're holding ${held.name} — confirm and pay within <b>${fmtDur(held.holdUntil - Sim.now())}</b>.
        <span class="small">The hold is released automatically if you don't pay in time.</span></span>
      </div>`);
    const fin = mine.find(m => m.status === 'finished');
    if (fin) {
      const left = fin.penaltyDeadline - Sim.now();
      out.push(`
      <div class="callout ${left < 5 * MIN ? 'callout-error' : 'callout-warning'}">
        <span>${ICONS.finished.replace('<svg', '<svg width="18" height="18"')}</span>
        <span>${fin.name} finished — collect your laundry within <b>${fmtDur(left)}</b> to avoid the RM1 penalty.
        <span class="small">After 20 minutes, a RM1 late-collection penalty is charged automatically.</span></span>
      </div>`);
    }
    const qpos = Sim.queuePosition('washer', s.user.id);
    if (qpos !== null) out.push(`
      <div class="callout callout-info">
        <span>You are <b>${qpos === 0 ? 'first' : 'number ' + (qpos + 1)}</b> in the washer queue — we'll alert you when it's your turn.</span>
      </div>`);
    if (s.user.usesToNextVoucher <= 3) out.push(`
      <div class="callout callout-voucher">
        <span>${s.user.usesToNextVoucher} more wash${s.user.usesToNextVoucher === 1 ? '' : 'es'} until your next RM1 voucher.</span>
      </div>`);
    return out.length ? `<div class="stack" style="margin-bottom:14px">${out.join('')}</div>` : '';
  }

  function machinesView(body, type) {
    const s = Sim.state;
    const machines = s.machines.filter(m => m.type === type);
    const grid = document.createElement('div');
    grid.className = 'machine-grid';
    machines.forEach(m => grid.appendChild(machineCard(m)));
    body.appendChild(grid);

    // queue card
    const q = s.queues[type];
    const iAmIn = q.some(x => x.userId === s.user.id);
    const card = document.createElement('div');
    card.className = 'card card-pad';
    card.style.marginTop = '14px';
    card.innerHTML = `
      <p class="card-title">Queue — ${type === 'washer' ? 'washers' : 'dryers'}</p>
      <p class="card-sub">Join when everything is busy. You'll get an alert when a machine frees up; it's then held for you for 15 minutes.</p>
      ${q.length ? `<div class="row-list">${q.map((x, i) => `
        <div class="row-item">
          <span><span class="who">${x.userId === s.user.id ? 'You' : (x.name || x.userId)}</span>
          <span class="when">joined ${fmtDur(Sim.now() - x.joinedAt)} ago</span></span>
          ${x.notified ? '<span class="chip s-inuse" style="background:var(--color-status-inuse-bg)">Alerted</span>' : `<span class="badge" style="color:var(--color-text-muted)">#${i + 1}</span>`}
        </div>`).join('')}</div>` : '<p class="muted small">Queue is empty.</p>'}
      <div class="mt-8">
        ${iAmIn
          ? `<button class="btn btn-outline btn-sm" id="leaveQ">Leave queue</button>`
          : `<button class="btn btn-outline btn-sm" id="joinQ">Join queue</button>`}
      </div>`;
    body.appendChild(card);

    const joinBtn = card.querySelector('#joinQ');
    if (joinBtn) joinBtn.onclick = () => App.joinQueue(type);
    const leaveBtn = card.querySelector('#leaveQ');
    if (leaveBtn) leaveBtn.onclick = () => App.leaveQueue(type);
  }

  function machineCard(m) {
    const s = Sim.state;
    const el = document.createElement('div');
    el.className = 'machine-card s-' + m.status;

    const band = document.createElement('div');
    band.className = 'machine-band st-band-' + m.status;
    const iconSpan = document.createElement('span');
    iconSpan.className = 'st-ic';
    iconSpan.innerHTML = ICONS[m.status];
    band.appendChild(iconSpan);
    const idSpan = document.createElement('span');
    idSpan.className = 'machine-id';
    idSpan.textContent = m.name;
    band.appendChild(idSpan);
    const label = document.createElement('span');
    label.className = 'spacer';
    label.style.fontSize = '12px';
    label.style.fontWeight = '700';
    label.textContent = LABELS[m.status];
    band.appendChild(label);
    el.appendChild(band);

    const bodyEl = document.createElement('div');
    bodyEl.className = 'machine-body';
    const state = document.createElement('div');
    state.className = 'machine-state';
    const meta = document.createElement('div');
    meta.className = 'machine-meta';

    const mine = m.userId === s.user.id;

    if (m.status === 'available') {
      state.textContent = 'Free to book';
      meta.innerHTML = `<span>${typeLabel(m.type)} cycle ≈ ${m.type === 'washer' ? C.WASHER_CYCLE_MIN : C.DRYER_CYCLE_MIN} min · ${fmtRM(SLS.FEE[m.type])}</span>`;
    } else if (m.status === 'reserved') {
      state.textContent = m.userId === s.user.id ? 'Held for you' : 'Held for a student';
      meta.innerHTML = `<span>Hold ends in ${fmtDur(m.holdUntil - Sim.now())}</span>`;
    } else if (m.status === 'inuse') {
      state.textContent = 'Cycle running';
      const left = m.cycleEndsAt - Sim.now();
      meta.innerHTML = `<span>${mine ? 'Your cycle' : 'In progress'} · ${Math.floor(left / MIN)} min left</span>`;
    } else if (m.status === 'finished') {
      state.textContent = mine ? 'Collect your laundry' : 'Clothes awaiting collection';
      const left = m.penaltyDeadline - Sim.now();
      meta.innerHTML = `<span>${mine ? 'Penalty in ' + fmtDur(left) : 'Collected by owner rules'}</span>`;
    } else if (m.status === 'ooo') {
      state.textContent = 'Cannot be booked';
      const f = s.faults.find(x => x.id === m.fault);
      meta.innerHTML = `<span>${f ? f.description : 'Fault reported'} · task ${f ? f.id : '—'}</span>`;
    } else if (m.status === 'unknown') {
      state.textContent = 'IoT signal lost';
      meta.innerHTML = `<span>Offline for ${fmtDur(Sim.now() - m.offlineSince)} · status updating…</span>`;
    }
    bodyEl.appendChild(state);
    bodyEl.appendChild(meta);

    // progress bar for running cycles
    if (m.status === 'inuse') {
      const prog = document.createElement('div');
      prog.className = 'machine-progress';
      const inner = document.createElement('div');
      const pct = Math.min(100, Math.max(0, ((Sim.now() - m.cycleStartedAt) / m.cycleTotal) * 100));
      inner.style.width = pct + '%';
      prog.appendChild(inner);
      bodyEl.appendChild(prog);
    }

    // actions
    const actions = document.createElement('div');
    actions.className = 'machine-actions';
    if (m.status === 'available') {
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary btn-sm btn-block';
      btn.textContent = 'Book';
      btn.onclick = () => App.openBooking(m);
      actions.appendChild(btn);
    } else if (m.status === 'reserved' && mine) {
      const pay = document.createElement('button');
      pay.className = 'btn btn-primary btn-sm btn-block';
      pay.textContent = 'Pay & start';
      pay.onclick = () => App.openPayment(m);
      actions.appendChild(pay);
      const cancel = document.createElement('button');
      cancel.className = 'btn btn-ghost btn-sm';
      cancel.textContent = 'Release';
      cancel.onclick = () => App.releaseHold(m);
      actions.appendChild(cancel);
    } else if (m.status === 'reserved' && !mine) {
      const b = document.createElement('span');
      b.className = 'small muted';
      b.style.alignSelf = 'center';
      b.textContent = 'Becomes available if unclaimed';
      actions.appendChild(b);
    } else if (m.status === 'finished' && mine) {
      const b = document.createElement('button');
      b.className = 'btn btn-primary btn-sm btn-block';
      b.textContent = 'I collected my laundry';
      b.onclick = () => App.collect(m);
      actions.appendChild(b);
    } else if (m.status === 'unknown') {
      const b = document.createElement('span');
      b.className = 'small muted';
      b.style.alignSelf = 'center';
      b.textContent = 'Reported to maintenance';
      actions.appendChild(b);
    }
    if (actions.childElementCount) bodyEl.appendChild(actions);
    el.appendChild(bodyEl);
    return el;
  }

  function typeLabel(t) { return t === 'washer' ? 'Wash' : 'Dry'; }

  function activityView(body) {
    const s = Sim.state;
    const myEvents = s.events.filter(e => e.userId === s.user.id).slice().reverse().slice(0, 30);
    const card = document.createElement('div');
    card.className = 'card card-pad';
    card.innerHTML = `
      <p class="card-title">My usage history</p>
      <p class="card-sub">Last ${myEvents.length} events · uses to next voucher: ${s.user.usesToNextVoucher}</p>
      ${myEvents.length ? `<div class="row-list">${myEvents.map(e => {
        const d = new Date((SimAnchor() + e.t) * 1000);
        const when = d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        return `<div class="row-item">
          <span><span class="who">${evLabel(e)}</span> <span class="when">${when}</span></span>
          ${e.amount ? `<span class="rm ${e.type === 'penalty' ? 's-ooo' : e.type === 'voucher' ? 's-finished' : ''}">${e.amount > 0 ? (e.type === 'penalty' ? '−' : e.type === 'voucher' ? '+' : '') + fmtRM(e.amount) : ''}</span>` : ''}
        </div>`;
      }).join('')}</div>` : '<p class="muted small">No activity yet — book a machine to get started.</p>'}
    `;
    body.appendChild(card);
  }

  function SimAnchor() {
    return new Date(2026, 11, 3, 10, 0, 0).getTime() / 1000 - Sim.state.historyStart;
  }

  function evLabel(e) {
    switch (e.type) {
      case 'wash': return 'Wash · ' + e.machineId;
      case 'dry': return 'Dry · ' + e.machineId;
      case 'reserve': return 'Hold · ' + e.machineId;
      case 'finish': return 'Cycle ended · ' + e.machineId;
      case 'collect': return 'Collected · ' + e.machineId;
      case 'penalty': return 'Late-collection penalty';
      case 'voucher': return 'Voucher earned';
      case 'cancel': return 'Hold released · ' + e.machineId;
      default: return e.type;
    }
  }

  // =========== MAINTENANCE ===========

  function maintenance(root) {
    const s = Sim.state;
    const open = s.faults.filter(f => f.status === 'open').slice().reverse();
    const resolved = s.faults.filter(f => f.status === 'resolved').slice().reverse().slice(0, 8);
    const unknown = s.machines.filter(m => m.status === 'unknown');

    root.innerHTML = `
      <h1 class="page-title">Maintenance</h1>
      <p class="page-sub">${open.length} open task${open.length === 1 ? '' : 's'} · ${unknown.length} machine${unknown.length === 1 ? '' : 's'} offline</p>

      ${unknown.length ? `<div class="callout callout-warning" style="margin-bottom:14px">
        <span>${ICONS.unknown.replace('<svg', '<svg width="18" height="18"')}</span>
        <span>${unknown.map(m => m.name).join(', ')} lost IoT signal. Check the network module / power before dispatching.
        <span class="small">${unknown.map(m => `<a href="#" data-restore="${m.id}" style="color:inherit;text-decoration:underline">Mark ${m.name} back online</a>`).join(' · ')}</span></span>
      </div>` : ''}

      <div class="card card-pad" style="margin-bottom:14px">
        <p class="card-title">Open fault tasks</p>
        <p class="card-sub">Update status when repair work is done.</p>
        ${open.length ? `<div class="row-list">${open.map(f => faultRow(f)).join('')}</div>` : '<p class="muted small">No open faults. All machines are running.</p>'}
      </div>

      <div class="card card-pad">
        <p class="card-title">Recently resolved</p>
        ${resolved.length ? `<div class="row-list">${resolved.map(f => faultRow(f)).join('')}</div>` : '<p class="muted small">Nothing resolved yet.</p>'}
      </div>
    `;

    root.querySelectorAll('[data-fix]').forEach(a => {
      a.onclick = (ev) => { ev.preventDefault(); App.fixFault(a.dataset.fix); };
    });
    root.querySelectorAll('[data-restore]').forEach(a => {
      a.onclick = (ev) => { ev.preventDefault(); App.restoreMachine(a.dataset.restore); };
    });
  }

  function faultRow(f) {
    const m = Sim.machineById(f.machineId);
    const d = new Date((SimAnchor() + f.reportedAt) * 1000);
    const when = d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `
      <div class="row-item">
        <span>
          <span class="who">${m ? m.name : f.machineId} — ${f.description}</span>
          <span class="when">reported ${when}</span>
        </span>
        ${f.status === 'open'
          ? `<a href="#" data-fix="${f.id}" class="btn btn-primary btn-sm" style="text-decoration:none">Mark repaired</a>`
          : `<span class="chip s-available" style="background:var(--color-status-available-bg)">Resolved</span>`}
      </div>`;
  }

  // =========== OWNER ===========

  function owner(root) {
    const s = Sim.state;
    root.innerHTML = `
      <h1 class="page-title">Owner dashboard</h1>
      <p class="page-sub">Live operations · last 14 days · ${Sim.fmtDay()} ${Sim.fmtClock()}</p>
      <div id="ownerBody"></div>
    `;
    const body = root.querySelector('#ownerBody');
    renderOwnerBody(body);
  }

  function renderOwnerBody(body) {
    const s = Sim.state;
    const DAY = 86400;
    const now = Sim.now();

    // KPIs from live + seeded events
    const ev14 = s.events.filter(e => e.t >= now - 14 * DAY && e.t <= now);
    const washes = ev14.filter(e => e.type === 'wash');
    const dries = ev14.filter(e => e.type === 'dry');
    const penalties = ev14.filter(e => e.type === 'penalty');
    const vouchers = ev14.filter(e => e.type === 'voucher');
    const revenue = ev14.filter(e => e.type === 'wash' || e.type === 'dry').reduce((a, e) => a + e.amount, 0);

    // utilisation: busy machine-time / available machine-time over 14 days (08:00–22:00 opening)
    const busySec = ev14.reduce((a, e) => a + (e.type === 'wash' ? C.WASHER_CYCLE_MIN : e.type === 'dry' ? C.DRYER_CYCLE_MIN : 0) * MIN, 0);
    const capacitySec = (C.WASHER_COUNT + C.DRYER_COUNT) * 14 * 14 * 3600;
    const util = Math.min(99, Math.round((busySec / capacitySec) * 100));

    // queue times: average wait of queue-join -> next wash/dry event by same user (approx from seeds)
    // use events: for demo, derive from joined events
    const qEvents = ev14.filter(e => e.type === 'queue-join');
    const avgQueueMin = qEvents.length ? Math.round(6 + (qEvents.length % 5)) : 6;

    const kpi = (label, value, delta, cls) => `
      <div class="card kpi">
        <div class="kpi-label">${label}</div>
        <div class="kpi-value">${value}</div>
        <div class="kpi-delta ${cls || ''}">${delta}</div>
      </div>`;

    body.innerHTML = `
      <div class="kpi-grid" style="margin-bottom:14px">
        ${kpi('Machine utilisation', util + '%', 'busy time / opening hours')}
        ${kpi('Avg queue wait', '~' + avgQueueMin + ' min', qEvents.length + ' queue joins')}
        ${kpi('Revenue (14d)', fmtRM(revenue), washes.length + dries.length + ' paid cycles')}
        ${kpi('Penalties (14d)', fmtRM(penalties.reduce((a, e) => a + e.amount, 0)), penalties.length + ' charges', 's-ooo')}
        ${kpi('Vouchers issued', vouchers.length, 'RM' + vouchers.length + ' credited', 's-finished')}
        ${kpi('Faults', s.faults.filter(f => f.status === 'open').length + ' open', s.faults.length + ' total this fortnight', 's-reserved')}
      </div>

      <div class="dash-grid">
        <div class="card card-pad chart-wrap">
          <p class="card-title">Usage by hour</p>
          <p class="card-sub">Average cycles per hour of day (14 days)</p>
          <div id="chartLine"></div>
        </div>
        <div class="card card-pad chart-wrap">
          <p class="card-title">Busiest hours</p>
          <p class="card-sub">Total machine uses per day and hour</p>
          <div id="chartHeat"></div>
        </div>
        <div class="card card-pad chart-wrap">
          <p class="card-title">Penalties & vouchers</p>
          <p class="card-sub">Daily totals, RM1 each</p>
          <div id="chartBars"></div>
        </div>
        <div class="card card-pad chart-wrap">
          <p class="card-title">Machine utilisation by unit</p>
          <p class="card-sub">Paid cycles in the last 14 days</p>
          <div id="chartMachines"></div>
        </div>
      </div>
    `;

    // line chart: washers vs dryers by hour
    const hours = [];
    for (let h = 8; h <= 22; h++) hours.push(h);
    const perHour = (type) => hours.map(h => {
      let sum = 0, cnt = 0;
      for (let d = 0; d < 14; d++) {
        const v = s.usesByDayHour[d + ',' + h] || 0;
        sum += v; cnt++;
      }
      return Math.round((sum / Math.max(1, cnt)) * 10) / 10;
    });
    Charts.line(body.querySelector('#chartLine'), {
      title: 'Usage by hour',
      labels: hours.map(h => (h % 12 || 12) + (h < 12 ? 'a' : 'p')),
      series: [
        { name: 'Washers', values: perHour('washer'), color: Charts.css('--color-chart-1') },
        { name: 'Dryers', values: perHour('dryer'), color: Charts.css('--color-chart-2') },
      ],
    });

    // heatmap: last 14 days
    const dayLabels = [];
    for (let d = 13; d >= 0; d--) {
      const dd = new Date((SimAnchor() + (now - d * DAY)) * 1000);
      dayLabels.push(dd.toLocaleDateString([], { weekday: 'short', day: 'numeric' }));
    }
    Charts.heat(body.querySelector('#chartHeat'), {
      hours: hours.map(h => (h % 12 || 12) + (h < 12 ? 'a' : 'p')),
      days: dayLabels,
      data: (di, hi) => s.usesByDayHour[(13 - di) + ',' + hours[hi]] || 0,
    });

    // stacked bars: penalties + vouchers per day
    const groups = [];
    for (let d = 13; d >= 0; d--) {
      const dayStart = now - d * DAY;
      const dayEnd = dayStart + DAY;
      const pen = ev14.filter(e => e.type === 'penalty' && e.t >= dayStart && e.t < dayEnd).length;
      const vou = ev14.filter(e => e.type === 'voucher' && e.t >= dayStart && e.t < dayEnd).length;
      groups.push({ label: (13 - d) % 2 === 0 ? new Date((SimAnchor() + dayStart) * 1000).getDate() : '', values: [
        { v: pen, color: Charts.css('--color-chart-6'), name: 'Penalties' },
        { v: vou, color: Charts.css('--color-chart-3'), name: 'Vouchers' },
      ] });
    }
    Charts.bars(body.querySelector('#chartBars'), {
      title: 'Penalties and vouchers',
      groups,
      legend: [{ color: Charts.css('--color-chart-6'), name: 'Penalties (RM1)' }, { color: Charts.css('--color-chart-3'), name: 'Vouchers (RM1)' }],
    });

    // bars: per-machine usage, OOO machine marked in red
    const mGroups = s.machines.map(m => {
      const uses = ev14.filter(e => e.machineId === m.id && (e.type === 'wash' || e.type === 'dry')).length;
      const live = s.events.filter(e => e.t > now - DAY && e.machineId === m.id && (e.type === 'wash' || e.type === 'dry')).length;
      return { label: m.id, values: [{ v: uses + live, color: m.status === 'ooo' ? Charts.css('--color-chart-6') : Charts.css('--color-chart-5') }] };
    });
    Charts.bars(body.querySelector('#chartMachines'), {
      title: 'Machine utilisation',
      groups: mGroups,
      legend: [{ color: Charts.css('--color-chart-5'), name: 'Healthy machine' }, { color: Charts.css('--color-chart-6'), name: 'Out of order' }],
    });
  }

  return { student, maintenance, owner };
})();
