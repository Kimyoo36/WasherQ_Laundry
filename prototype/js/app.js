/* Smart Laundry System — app controller: role switch, modals, toasts, actions. */

const App = (function () {
  'use strict';

  const C = SLS.CONSTANTS;
  const MIN = SLS.MIN;
  const fmtRM = (n) => 'RM' + (n % 1 ? n.toFixed(2) : n);

  let role = 'student';
  let renderPending = false;
  let clockPending = false;

  const appRoot = document.getElementById('app');
  const roleSwitch = document.getElementById('roleSwitch');
  const modalRoot = document.getElementById('modalRoot');
  const toastRoot = document.getElementById('toastRoot');

  // ---------- shell ----------

  function buildRoleSwitch() {
    const roles = [
      ['student', 'Student'],
      ['maintenance', 'Maintenance'],
      ['owner', 'Owner'],
    ];
    roleSwitch.innerHTML = '';
    roles.forEach(([id, label]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.setAttribute('aria-pressed', String(role === id));
      b.onclick = () => { role = id; buildRoleSwitch(); render(); };
      roleSwitch.appendChild(b);
    });
  }

  function render() {
    closeModal();
    appRoot.innerHTML = '';
    if (role === 'student') Views.student(appRoot);
    else if (role === 'maintenance') Views.maintenance(appRoot);
    else Views.owner(appRoot);
    ensureSimBar();
  }

  // throttle re-renders: sim ticks fire every second
  function scheduleRender() {
    if (renderPending) return;
    renderPending = true;
    requestAnimationFrame(() => {
      renderPending = false;
      const scroll = window.scrollY;
      appRoot.innerHTML = '';
      if (role === 'student') Views.student(appRoot);
      else if (role === 'maintenance') Views.maintenance(appRoot);
      else Views.owner(appRoot);
      window.scrollTo(0, scroll);
    });
  }

  // ---------- sim bar ----------

  function ensureSimBar() {
    if (document.getElementById('simBar')) return;
    const bar = document.createElement('div');
    bar.className = 'sim-bar';
    bar.id = 'simBar';
    bar.innerHTML = `
      <span class="clock" id="simClock">${Sim.fmtClock()}</span>
      <span>${Sim.fmtDay()}</span>
      <span class="spacer"></span>
      <label>Speed
        <select id="simSpeed" aria-label="Simulation speed">
          <option value="1">1× (real time)</option>
          <option value="60" selected>60× (1s = 1 min)</option>
          <option value="300">300× (1s = 5 min)</option>
          <option value="900">900× (1s = 15 min)</option>
        </select>
      </label>
      <label><input type="checkbox" id="simDark" style="vertical-align:middle"> Dark mode</label>
    `;
    document.body.appendChild(bar);
    bar.querySelector('#simSpeed').onchange = (e) => Sim.setSpeed(Number(e.target.value));
    bar.querySelector('#simDark').onchange = (e) => {
      document.documentElement.dataset.theme = e.target.checked ? 'dark' : 'light';
      render();
    };
  }

  // ---------- toasts ----------

  function toast(kind, title, msg) {
    const t = document.createElement('div');
    t.className = 'toast toast-' + kind;
    t.innerHTML = `<div><b>${title}</b>${msg ? '<span class="small" style="font-weight:400;display:block">' + msg + '</span>' : ''}</div>`;
    toastRoot.appendChild(t);
    while (toastRoot.childElementCount > 3) toastRoot.firstElementChild.remove();
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 320); }, 5200);
  }

  // ---------- modals ----------

  function closeModal() { modalRoot.innerHTML = ''; }

  function modal(title, iconName, bodyHTML, onMount) {
    modalRoot.innerHTML = `
      <div class="modal-overlay" id="modalOverlay">
        <div class="modal" role="dialog" aria-modal="true" aria-label="${title}">
          <div class="modal-header">
            <span class="mic">${iconName}</span>
            <span>${title}</span>
            <button class="x" aria-label="Close">✕</button>
          </div>
          <div class="modal-body">${bodyHTML}</div>
        </div>
      </div>`;
    modalRoot.querySelector('.x').onclick = closeModal;
    modalRoot.querySelector('#modalOverlay').addEventListener('mousedown', (e) => {
      if (e.target.id === 'modalOverlay') closeModal();
    });
    if (onMount) onMount(modalRoot);
  }

  // ---------- student actions ----------

  function openBooking(m) {
    const s = Sim.state;
    const fee = SLS.FEE[m.type];
    modal('Book ' + m.name, '⏱', `
      <div class="callout callout-info">
        <span>This machine will be <b>held for you for 15 minutes</b> while you confirm payment.
        <span class="small">If you don't pay in time, the hold is released automatically.</span></span>
      </div>
      <div class="mt-16">
        <div class="kv"><span class="k">Machine</span><span class="v">${m.name}</span></div>
        <div class="kv"><span class="k">Cycle</span><span class="v">${m.type === 'washer' ? C.WASHER_CYCLE_MIN + ' min wash' : C.DRYER_CYCLE_MIN + ' min dry'}</span></div>
        <div class="kv"><span class="k">Fee</span><span class="v">${fmtRM(fee)}</span></div>
        <div class="kv"><span class="k">Your credits</span><span class="v">${fmtRM(s.user.credits)}</span></div>
        ${s.user.voucherCount ? `<div class="kv"><span class="k">Vouchers available</span><span class="v">${s.user.voucherCount} × RM1</span></div>` : ''}
      </div>
      <div class="modal-actions">
        <button class="btn btn-outline" id="mCancel">Cancel</button>
        <button class="btn btn-primary" id="mHold">Hold for me</button>
      </div>
    `, (root) => {
      root.querySelector('#mCancel').onclick = closeModal;
      root.querySelector('#mHold').onclick = () => {
        Sim.reserve(m, s.user.id);
        closeModal();
        toast('info', m.name + ' held for you', 'Confirm payment within 15 minutes to start the cycle.');
        render();
      };
    });
  }

  function openPayment(m) {
    const s = Sim.state;
    const fee = SLS.FEE[m.type];
    const withVoucher = s.user.voucherCount > 0;
    const payable = withVoucher ? Math.max(0, fee - 1) : fee;
    modal('Pay & start', '💳', `
      <div class="field">
        <label for="payMethod">Payment method</label>
        <select id="payMethod">
          <option value="wallet">Campus wallet (${fmtRM(s.user.credits)} available)</option>
          <option value="card">Debit / credit card</option>
          <option value="online">FPX online banking</option>
          <option value="fail">Card ending 4921 — will fail (demo)</option>
        </select>
      </div>
      <div class="kv"><span class="k">Machine</span><span class="v">${m.name}</span></div>
      <div class="kv"><span class="k">Fee</span><span class="v">${fmtRM(fee)}</span></div>
      ${withVoucher ? `<div class="kv"><span class="k">Voucher applied</span><span class="v s-finished">− RM1</span></div>` : ''}
      <div class="kv"><span class="k">Total</span><span class="v">${fmtRM(payable)}</span></div>
      <div class="modal-actions">
        <button class="btn btn-outline" id="pCancel">Back</button>
        <button class="btn btn-primary" id="pPay">Pay ${fmtRM(payable)}</button>
      </div>
    `, (root) => {
      root.querySelector('#pCancel').onclick = () => { closeModal(); openBooking(m); };
      root.querySelector('#pPay').onclick = () => {
        const method = root.querySelector('#payMethod').value;
        closeModal();
        if (method === 'fail') {
          Sim.log('pay-fail', m, s.user.id, 0, 'card declined');
          toast('error', 'Payment failed', 'Your card was declined. The hold on ' + m.name + ' is still active — try another method.');
          render();
          return;
        }
        if (withVoucher) {
          s.user.voucherCount--;
          Sim.log('voucher-use', m, s.user.id, 1, 'voucher redeemed');
        }
        Sim.startCycle(m, s.user.id);
        toast('success', 'Payment successful', m.name + " started — " + (m.type === 'washer' ? C.WASHER_CYCLE_MIN : C.DRYER_CYCLE_MIN) + " min. We'll alert you when it's done.");
        render();
      };
    });
  }

  function releaseHold(m) {
    Sim.cancelReserve(m);
    toast('info', 'Hold released', m.name + ' is available again.');
    render();
  }

  function collect(m) {
    Sim.collectLaundry(m, Sim.state.user.id);
    render();
  }

  function joinQueue(type) {
    const s = Sim.state;
    s.queues[type].push({ userId: s.user.id, name: 'You', joinedAt: Sim.now(), notified: false });
    Sim.log('queue-join', null, s.user.id, 0, type);
    toast('info', 'You joined the ' + type + ' queue', "We'll alert you the moment a machine frees up.");
    render();
  }

  function leaveQueue(type) {
    const s = Sim.state;
    const q = s.queues[type];
    const i = q.findIndex(x => x.userId === s.user.id);
    if (i >= 0) q.splice(i, 1);
    toast('info', 'Left the queue', '');
    render();
  }

  // ---------- maintenance actions ----------

  function fixFault(faultId) {
    const s = Sim.state;
    const f = s.faults.find(x => x.id === Number(faultId));
    if (!f) return;
    const m = Sim.machineById(f.machineId);
    modal('Mark repaired', '🔧', `
      <p style="margin:0 0 12px">Confirm that <b>${m ? m.name : f.machineId}</b> was repaired and is safe to return to service.</p>
      <div class="kv"><span class="k">Fault</span><span class="v">${f.description}</span></div>
      <div class="modal-actions">
        <button class="btn btn-outline" id="fCancel">Cancel</button>
        <button class="btn btn-primary" id="fOk">Mark repaired</button>
      </div>
    `, (root) => {
      root.querySelector('#fCancel').onclick = closeModal;
      root.querySelector('#fOk').onclick = () => {
        if (m && m.status === 'ooo') Sim.resolveFault(m);
        else if (f) { f.status = 'resolved'; f.resolvedAt = Sim.now(); }
        closeModal();
        toast('success', 'Fault resolved', (m ? m.name : f.machineId) + ' is back in service.');
        render();
      };
    });
  }

  function restoreMachine(machineId) {
    const m = Sim.machineById(machineId);
    if (m) Sim.restoreUnknown(m);
    toast('success', 'Signal restored', m.name + ' is reporting again.');
    render();
  }

  // ---------- pop-ups driven by the sim ----------

  function popupCycleEnd(m) {
    modal('Cycle finished', '🔔', `
      <div class="callout callout-info">
        <span><b>${m.name} is done.</b> Your laundry is ready for collection.
        <span class="small">Collect within 20 minutes to avoid the RM1 late-collection penalty.</span></span>
      </div>
      <div class="mt-16 callout callout-warning">
        <span>Collect by <b id="popDeadline"></b> — a countdown is shown on your Machines page.</span>
      </div>
      <div class="modal-actions">
        <button class="btn btn-outline" id="cLater">Later</button>
        <button class="btn btn-primary" id="cOk">Got it</button>
      </div>
    `, (root) => {
      const dl = new Date((SimAnchor() + m.penaltyDeadline) * 1000);
      root.querySelector('#popDeadline').textContent = dl.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      root.querySelector('#cLater').onclick = closeModal;
      root.querySelector('#cOk').onclick = closeModal;
    });
  }

  function popupYourTurn(m) {
    modal('Your turn', '🔔', `
      <div class="callout callout-info">
        <span><b>${m.name} is free — it's your turn.</b>
        <span class="small">Book now: the machine will be held for you for 15 minutes.</span></span>
      </div>
      <div class="modal-actions">
        <button class="btn btn-outline" id="tSkip">Not now</button>
        <button class="btn btn-primary" id="tBook">Book ${m.name}</button>
      </div>
    `, (root) => {
      root.querySelector('#tSkip').onclick = closeModal;
      root.querySelector('#tBook').onclick = () => {
        closeModal();
        if (m.status === 'available') openBooking(m);
        else render();
      };
    });
  }

  function SimAnchor() {
    return new Date(2026, 11, 3, 10, 0, 0).getTime() / 1000 - Sim.state.historyStart;
  }

  // ---------- boot ----------

  function init() {
    Sim.init();
    buildRoleSwitch();
    render();
    Sim.on((kind) => {
      if (kind === 'clock') {
        const c = document.getElementById('simClock');
        if (c) c.textContent = Sim.fmtClock();
        // light refresh: countdown text re-renders every ~5 virtual minutes
        if (Sim.now() % (5 * MIN) === 0) scheduleRender();
      } else if (kind === 'state') {
        scheduleRender();
      }
    });
  }

  return {
    init, render, toast,
    openBooking, openPayment, releaseHold, collect, joinQueue, leaveQueue,
    fixFault, restoreMachine, popupCycleEnd, popupYourTurn,
  };
})();

window.addEventListener('DOMContentLoaded', App.init);
