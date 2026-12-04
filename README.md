# Online Laundry Universiti Kebangsaan Malaysia

Web system for the UKM campus laundry room (5 washers ≈ 45 min, 5 dryers ≈ 35 min,
IoT-controlled), run by a private owner. Students book machines and pay in-system,
the maintenance crew handles faults, and the owner gets a full operations dashboard.

## Tech stack

| Layer     | Technology |
|-----------|------------|
| Frontend  | React 19 + Material UI (Vite), responsive, light & dark mode |
| Backend   | Django + Django REST Framework, session auth, hashed passwords |
| Database  | SQLite (dev) — MySQL config documented in `backend/config/settings.py` |
| Charts    | Chart.js via react-chartjs-2 |
| Payments  | Payment flow behind `/api/machines/<id>/pay/` — swap in ToyyibPay/Billplz sandbox in production |
| Real time | Polling every 8 s in dev; designed for Django Channels + MQTT in production (see below) |

> Dev substitutions: Node.js is a portable install in `../node-portable` (no system install);
> SQLite instead of MySQL; a Django-side engine (`core/engine.py`) simulates the IoT layer
> (heartbeats, cycle end, auto-assignment) instead of Mosquitto/Channels; payment success/failure
> is simulated. All switch points are isolated and documented.

## PWA & QR

- `public/manifest.webmanifest` + `public/sw.js` (app-shell precache, network-first API,
  push handler). Service worker registers **only in production builds** (`import.meta.env.PROD`)
  so Vite dev-server caching never goes stale.
- Install prompt via `beforeinstallprompt`; iPhone users get an explicit
  "Share → Add to Home Screen" hint (iOS web push requires Home Screen install).
- Door QR: `public/door-qr.png` → `https://laundry.ukm.edu.my/login` (configurable via
  `PUBLIC_BASE_URL` in `deploy/.env.example`); printable poster at `/door-poster.html`.

## Run it

```bash
# 1. backend (http://localhost:8000)
cd backend
python -m venv .venv && .venv/Scripts/activate    # optional
pip install -r requirements.txt
python manage.py migrate
python manage.py seed          # 9 demo accounts + 14 days of history
python manage.py test core     # 14 backend tests (pricing, combo, wallet, basket…)
python manage.py runserver 8000

# 2. frontend (http://localhost:5173)
cd ../frontend
npm install                    # use node-portable/node-v22.14.0-win-x64 if no system Node
npm run dev
```

### Demo accounts

Demo accounts (all use password `Demo@1234`) — click a card in the login page
**Demo Accounts panel** to autofill. Student mode shows the 6 students; admin
mode shows the owner and 2 crew. Panel is controlled by `SHOW_DEMO_ACCOUNTS`
(default true in dev, **must be false in production**; accounts removed before launch).

| Role | Login | Demo state |
|------|-------|------------|
| Student | `aisyah.rahman@siswa.ukm.edu.my` (A187001) | New account |
| Student | `daniel.lim@siswa.ukm.edu.my` (A187002) | Active booking on a washer |
| Student | `nurul.huda@siswa.ukm.edu.my` (A187003) | 9 uses — next cycle issues the RM1 voucher |
| Student | `farid.hakim@siswa.ukm.edu.my` (A187004) | Has 1 claimed RM1 voucher |
| Student | `siti.mariam@siswa.ukm.edu.my` (A187005) | Queued on a dryer at position 2 |
| Student | `kevin.tan@siswa.ukm.edu.my` (A187006) | Has 1 unpaid RM1 late penalty |
| Owner | `owner@onlinelaundry.ukm.edu.my` | Admin dashboard |
| Crew | `hafiz.crew@onlinelaundry.ukm.edu.my` | Fault tasks |
| Crew | `rosnah.crew@onlinelaundry.ukm.edu.my` | Fault tasks |

## Screens and navigation flow

```
Login page (single combined page, no reloads)
 ├─ Student Login  →  Student Home (/)
 │    ├─ Machine Status Board (live grid W1–W5, D1–D5, filters, queue join)
 │    │    ├─ Book → 15-min hold → Pay dialog (FPX/e-wallet, voucher) → In Use → Finished → Collect
 │    │    └─ Pop-ups: cycle ended, your turn, hold reminder, penalty, voucher earned
 │    ├─ My History (usage table + unpaid penalties with Pay Now)
 │    ├─ My Vouchers (progress "n of 10", Claim)
 │    └─ Report a Problem (machine, faulty/dirty, description, photo)
 ├─ Sign Up (same card flips; inline validation; PDPA consent) → Student Home
 └─ Login as Admin (same card flips; role decides destination)
      ├─ Owner → Admin Dashboard (/admin): Overview KPIs + 4 charts,
      │   Login Activity (search/filter/CSV), Machines, Users, Penalties, Vouchers,
      │   Faults (assign to crew), Audit Log
      └─ Crew → Fault Tasks (/crew): open tasks, start repair / mark resolved,
          restore offline (status-unknown) machines
```

Role guards: every route re-checks authentication (also on BFCache back-button restores,
so pressing Back after logout never shows a protected page); wrong role redirects to the
correct home; logged-out users land on `/login`; already-logged-in users on `/login` are
redirected to their role home.

### Add-on A — Logout on every page
- Header shows the user chip (name · role · avatar) and a **visible Logout button** on every
  logged-in page (student, owner, crew; icon+text on mobile).
- Click → confirmation "Are you sure you want to log out?" (Cancel / Logout) → session ends,
  a `Logout` record is written to login activity (device + IP) → redirect to `/login` with
  "You have been logged out."
- **Auto logout after 30 min inactivity**, warning dialog at 28 min ("Stay logged in?"),
  logged as `Auto Logout` in the activity table.

### Add-on B — Illustrated machine board
- `<MachineImage>`: inline-SVG washer/dryer (flat orange body #F57C00, porthole with
  tumbling clothes; drum rotates while In Use, respects `prefers-reduced-motion`;
  dryer distinguished by vent lines + lint slot). Body colour never signals status.
- `<MachineCard>`: image + name + **status dot row** (green/blue/purple/amber/red/grey
  with text, aria-label and tooltip — never colour-only) + action button
  (Book / Pay & Start / Join Queue (n waiting) / Collect now / Unavailable).
- Board: legend, "n of 10 machines available" summary, filter chips
  (All / Washers / Dryers / Available only), sections "Washers (45 min)" /
  "Dryers (35 min)", 2-per-row on 360 px phones, 5-per-row on desktop, and a brief
  highlight when a machine's status changes.
- Same illustrated cards (read-only) power the login-page mini preview and the owner's
  **Live machine status** panel, where each card has "Mark Out of Order".

## Business rules implemented

- **Pricing: Washer RM 5.00 (45 min) · Dryer RM 6.00 (35 min)** — shown everywhere via the
  `<PricingTriangle />` 3-tier pyramid (RM 11 Wash+Dry combo at the apex, individual cycles
  in the middle, voucher/penalty/wallet at the base). Fees are read live from the API, so
  owner price changes in Admin propagate automatically.
- **Campus Wallet**: prepaid balance (RM 10/20/50 top-ups), one-tap payment for washes and
  penalties, full ledger, and **automatic refunds to the wallet when a machine breaks down
  mid-cycle** (with notification + audit log).
- **Wash + Dry Combo**: opt in when paying for a washer; ~10 minutes before the wash ends the
  student is auto-queued (or a dryer is held) with a notification.
- **Proactive alerts**: `ending_soon` (5 min before cycle end), `penalty_warning` (5 min before
  the 20-min collection deadline), both once per cycle; web-push opt-in with in-app fallback
  when VAPID keys aren't configured.
- **Holding basket**: overdue finished machines can be emptied by the crew into a numbered
  basket (student notified, machine freed for the queue, no penalty charged) — students mark
  retrieval, the owner sees the full log.
- **Peak-hour forecast**: `/api/board/peak-hours/` occupancy by hour (weekday/weekend) with
  "quietest hours today" on the student board and owner overview.
- Hold time **15 min**; unpaid holds auto-release and the machine is re-offered to the queue.
- Penalty **RM1 once per cycle** if clothes aren't collected within **20 min**; shown unpaid with a Pay Now button; owner can reverse it with a logged reason.
- Every 10th completed use issues one **RM1 voucher** automatically (progress bar + Claim); a voucher reduces one wash fee.
- One active booking/queue entry per machine type per student.
- Finished machines are **auto-assigned** to the head of the queue ("Your turn" alert + hold).
- Faulty machines become **Out of Order** instantly (cannot be booked); resolving a fault returns the machine to service and reassigns queued students.
- Lost IoT heartbeat → **Status Unknown** and penalties paused for that machine.
- Account locked 15 minutes after 5 failed logins; every login/signup/logout/lockout attempt is recorded.
- Colour is never the only signal: every machine status pairs colour + icon + label.

## Database tables

| Table | Key columns |
|-------|-------------|
| `core_user` | id, username (UKM email), password (hashed), first/last name, **role** (student/owner/crew), matric_number (unique), phone, is_suspended, failed_attempts, locked_until, uses_count, wallet_balance |
| `core_loginactivity` | id, user_id, username, role, **action** (login/failed_login/signup/logout/lockout), status, timestamp, ip_address, device |
| `core_machine` | id, code (W1–W5, D1–D5), machine_type, status, cycle_minutes, fee_rm, current_user_id, hold_expires_at, cycle_started_at, cycle_ends_at, cycle_finished_at, collect_deadline, heartbeat_at |
| `core_queueentry` | id, machine_type, user_id, joined_at, position, notified (unique per type+user) |
| `core_usagerecord` | id, user_id, machine_id, started_at, ended_at, collected_at, fee_rm, voucher_applied |
| `core_payment` | id, reference, user_id, usage_id, method (fpx/ewallet/card), amount_rm, status, purpose (wash_fee/penalty) |
| `core_penalty` | id, usage_id, user_id, amount_rm, charged_at, paid, reversed_at, reversed_by, reverse_reason, heartbeat_lost |
| `core_voucher` | id, code, user_id, issued_for_use, issued_at, claimed_at, used_at, used_on_usage_id |
| `core_faultreport` | id, machine_id, reported_by_id, kind (faulty/dirty), description, photo, status (open/in_repair/resolved), assigned_to_id, resolved_at, resolution_notes |
| `core_auditlog` | id, actor_id, action, target, details, timestamp |

Booking uses `select_for_update()` inside transactions, so two students can never book
the same machine (row-level locking; on MySQL use InnoDB).

## REST endpoints

**Auth**
- `POST /api/auth/login/` — body `{username, password, admin?, remember?}`; role-based `redirect` in response; logs activity; enforces lockout
- `POST /api/auth/register/` — validates UKM email, matric format, password strength, PDPA consent
- `POST /api/auth/logout/`, `GET /api/auth/me/`
- `GET /api/public/board/` — read-only availability counts for the login preview

**Student**
- `GET /api/board/` — live machines + my queues/penalties/vouchers
- `POST /api/machines/{id}/book/` · `cancel/` · `pay/` (`{method, use_voucher, fail}`) · `collect/`
- `POST /api/queue/` · `DELETE /api/queue/leave/`
- `GET /api/me/usage/` · `payments/` · `vouchers/`; `POST /api/vouchers/{id}/claim/`
- `POST /api/penalties/{id}/pay/`
- `GET /api/alerts/` — in-page alert inbox (web-push backup)
- `POST /api/faults/report/`

**Crew**
- `GET /api/crew/tasks/`; `POST /api/faults/{id}/update/` (`{status, notes}`)
- `POST /api/machines/{id}/restore/` — heartbeat back online

**Owner**
- `GET /api/admin/dashboard/` — KPI cards + chart datasets
- `GET /api/admin/login-activity/?q=&role=&action=&status=&date=&export=csv`
- CRUD `GET/POST /api/admin/machines/`, `PATCH /api/admin/machines/{id}/`
- `GET /api/admin/students/`, `POST /api/admin/users/{id}/action/` (suspend/activate/reset_password)
- `GET /api/admin/penalties/`, `POST /api/admin/penalties/{id}/reverse/`
- `GET /api/admin/vouchers/`, `/faults/`, `/audit/`, `/crew/`, `POST /api/faults/{id}/assign/`

## Design system

UKM deep blue (`#1660A8`) primary on near-white surfaces; status colours and feedback
tokens are the WCAG-AA + colour-blind-verified set from the palette design document
(`prototype/palette-final-check.py` re-verifies every contrast pair):
Available green, Reserved purple, In Use blue, Finished amber, Out of Order wine red,
Status Unknown slate — each always paired with a distinct icon and label.

## Production notes

- **MySQL:** set `DB_ENGINE=mysql` plus `DB_NAME/DB_USER/DB_PASSWORD` in the environment (see `deploy/.env.example`); mysqlclient, InnoDB and row locking are already used. All other settings (SECRET_KEY, DEBUG, ALLOWED_HOSTS, email, SHOW_DEMO_ACCOUNTS, LAUNDRY_SIMULATION) also read from the environment — dev defaults are safe, production values come from the `.env` file.
- **Realtime:** replace polling with Django Channels over WebSocket; `core/engine.py` marks the exact state transitions an MQTT consumer should drive.
- **Payments:** wire `pay()` in `core/views.py` to ToyyibPay/Billplz sandbox; the `fail` flag already models a declined payment.
- **Push:** add Firebase Cloud Messaging in `frontend/src/pages/StudentApp.jsx` where the in-page alert poller lives.
- **PDPA/TLS:** serve behind HTTPS, keep login activity recording as-is (audit requirement).
