import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Box, Card, CardContent, CardActions, Typography, Button, Chip, Stack, Grid,
  LinearProgress, Dialog, DialogTitle, DialogContent, DialogActions, TextField,
  Alert, Snackbar, IconButton, Tooltip, ToggleButtonGroup, ToggleButton, Badge,
  FormControlLabel, Checkbox, MenuItem, Select, FormControl, InputLabel, Fab, Paper,
} from '@mui/material';
import {
  CheckCircle, AccessTime, Autorenew, Notifications, Block, Help,
  Payment, Logout as LogoutIcon, History, ConfirmationNumber, ReportProblem,
  Close, Favorite, Timer, AccountCircle,
} from '@mui/icons-material';
import { alpha } from '@mui/material/styles';
import api from '../api';
import { useAuth } from '../auth';
import HistoryPage from './HistoryPage';
import VouchersPage from './VouchersPage';
import ReportFaultPage from './ReportFaultPage';
import AccountActivity from './AccountActivity';
import MachineCard, { StatusLegend } from '../components/MachineCard';
import PricingTriangle from '../components/PricingTriangle';
import PeakHoursCard from '../components/PeakHoursCard';
import { FeedbackDialog } from '../components/StarRating';
import { ShoppingBasket } from '@mui/icons-material';


const TAB_PATHS = {
  board: '/student/status',
  history: '/student/history',
  vouchers: '/student/vouchers',
  report: '/student/report',
  account: '/student/account',
};

export default function StudentApp() {
  const location = useLocation();
  const navigate = useNavigate();
  // tab derived from the URL so browser Back/Forward stays in sync
  const tab = Object.entries(TAB_PATHS).find(([, p]) => p === location.pathname)?.[0] || 'board';
  const go = (t) => navigate(TAB_PATHS[t]);
  return (
    <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1100, mx: 'auto' }}>
      {tab === 'board' && <Board />}
      {tab === 'history' && <HistoryPage />}
      {tab === 'vouchers' && <VouchersPage />}
      {tab === 'report' && <ReportFaultPage />}
      {tab === 'account' && <AccountActivity />}
      <BottomNav tab={tab} onGo={go} />
    </Box>
  );
}

function BottomNav({ tab, onGo }) {
  return (
    <Paper sx={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 10,
      display: { xs: 'flex', md: 'none' }, justifyContent: 'space-around', py: 0.5,
      borderTop: 1, borderColor: 'divider', borderRadius: 0 }} elevation={4}>
      {[
        ['board', 'Machines', <Autorenew />],
        ['history', 'History', <History />],
        ['vouchers', 'Vouchers', <ConfirmationNumber />],
        ['report', 'Report', <ReportProblem />],
        ['account', 'Account', <AccountCircle />],
      ].map(([id, label, icon]) => (
        <Button key={id} onClick={() => onGo(id)} sx={{ flexDirection: 'column', gap: 0.2, minWidth: 72 }}
          color={tab === id ? 'primary' : 'inherit'}>
          {icon}
          <Typography variant="caption" fontWeight={600}>{label}</Typography>
        </Button>
      ))}
    </Paper>
  );
}

function fmtCountdown(iso, nowMs) {
  const ms = new Date(iso) - nowMs;
  if (ms <= 0) return '0:00';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function Board() {
  const { user } = useAuth();
  const [basketItems, setBasketItems] = useState([]);
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('all'); // all | washer | dryer | available
  const [nowMs, setNowMs] = useState(Date.now());
  const [payMachine, setPayMachine] = useState(null);
  const [toast, setToast] = useState(null); // {severity, msg}
  const seenAlerts = useRef(new Set());
  const [dialog, setDialog] = useState(null); // {type:'your_turn'|'cycle_end', machine}
  const [feedback, setFeedback] = useState(null); // {machineCode, usageId}
  const statusSnapshot = useRef({});          // machine code -> status, for change highlight
  const [changedCodes, setChangedCodes] = useState(() => new Set());

  const claimBasketItem = async (id) => {
    await api.post(`/basket/${id}/claim/`).catch(() => {});
    setBasketItems(basketItems.filter((i) => i.id !== id));
  };

  const load = async () => {
    try {
      const [boardRes, basketRes] = await Promise.all([
        api.get('/board/'),
        api.get('/basket/').catch(() => ({ data: basketItems })),
      ]);
      setBasketItems(basketRes.data);
      const d = boardRes.data;
      // brief card highlight on status change (no page refresh)
      const prev = statusSnapshot.current;
      const changed = new Set();
      d.machines.forEach((m) => {
        if (prev[m.code] && prev[m.code] !== m.status) changed.add(m.code);
        prev[m.code] = m.status;
      });
      if (changed.size) {
        setChangedCodes(changed);
        setTimeout(() => setChangedCodes(new Set()), 1400);
      }
      setData(d);
    } catch { /* session expired handled by guard */ }
  };

  // live board + clock
  useEffect(() => {
    load();
    const poll = setInterval(load, 8000); // within 10 s SRS target
    const clock = setInterval(() => setNowMs(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(clock); };
  }, []);

  // in-page alerts (web push backup). Marked read server-side once shown,
  // so they never replay after reload.
  useEffect(() => {
    if (!data) return;
    api.get('/alerts/').then(({ data: alerts }) => {
      if (!alerts.length) return;
      const fresh = alerts.filter((a) => {
        const key = a.type + (a.machine || '') + a.at;
        if (seenAlerts.current.has(key)) return false;
        seenAlerts.current.add(key);
        return true;
      });
      fresh.forEach((a) => {
        if (a.type === 'cycle_end') {
          setDialog({ type: 'cycle_end', machine: a.machine, msg: a.message });
        } else if (a.type === 'your_turn') {
          setDialog({ type: 'your_turn', msg: a.message });
        } else {
          setToast({ severity: 'warning', msg: a.message });
        }
      });
      // clear the inbox so dismissed alerts don't replay next load
      if (fresh.length) {
        api.delete('/alerts/').catch(() => {});
      }
    }).catch(() => {});
  }, [data]);

  if (!data) return <LinearProgress sx={{ mt: 4 }} />;

  const myMachines = data.machines.filter((m) => m.current_user === user.id);
  const activePenalty = data.my_penalties.find((p) => !p.paid);

  const book = async (m) => {
    try {
      const { data: res } = await api.post(`/machines/${m.id}/book/`);
      setToast({ severity: 'success', msg: `${m.name} is held for you for 15 minutes. Pay to start the cycle.` });
      load();
    } catch (e) {
      setToast({ severity: 'error', msg: e?.response?.data?.detail || 'Booking failed.' });
      load();
    }
  };

  const collect = async (m) => {
    try {
      const { data } = await api.post(`/machines/${m.id}/collect/`);
      setToast({ severity: 'success', msg: 'Thanks for collecting on time!' });
      // the response carries this cycle's usage_id for the feedback dialog
      setFeedback({ machineCode: m.code, usageId: data.usage_id || null, machineId: m.id });
    } catch (e) {
      setToast({ severity: 'error', msg: e?.response?.data?.detail || 'Could not confirm collection.' });
    }
    load();
  };

  const joinQueue = async (type) => {
    try {
      const { data: q } = await api.post('/queue/', { machine_type: type });
      setToast({ severity: 'success',
        msg: q.assigned ? (q.message || 'A machine was free — it is now held for you.')
          : `You joined the ${type} queue at position ${q.position}. We'll alert you when it's your turn.` });
    } catch (e) {
      setToast({ severity: 'error', msg: e?.response?.data?.detail || 'Could not join queue.' });
    }
    load();
  };

  const leaveQueue = async (type) => {
    try {
      await api.delete('/queue/leave/', { data: { machine_type: type } });
      setToast({ severity: 'info', msg: `Left the ${type} queue.` });
    } catch (e) {
      setToast({ severity: 'error', msg: e?.response?.data?.detail || 'Could not leave queue.' });
    }
    load();
  };

  const cancelHold = async (m) => {
    try {
      await api.post(`/machines/${m.id}/cancel/`);
      setToast({ severity: 'info', msg: `Hold on ${m.name} released.` });
    } catch (e) {
      setToast({ severity: 'error', msg: e?.response?.data?.detail || 'Could not release the hold.' });
    }
    load();
  };

  const machinesOf = (t) => data.machines.filter((m) => m.machine_type === t);
  const allBusy = (t) => machinesOf(t).every((m) => !['available'].includes(m.status));

  return (
    <Box>
      {/* my-active banners (one per active machine — a combo shows two) */}
      {myMachines.filter((m) => m.status === 'reserved').map((m) => (
        <Alert key={m.code} icon={<AccessTime fontSize="inherit" />} severity="info" sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => cancelHold(m)}>
              Cancel hold
            </Button>
          }>
          You're holding <b>{m.name}</b> — pay within <b>{fmtCountdown(m.hold_expires_at, nowMs)}</b> or the hold is released.
        </Alert>
      ))}
      {myMachines.filter((m) => m.status === 'in_use').map((m) => (
        <Alert key={m.code} icon={<Autorenew fontSize="inherit" />} severity="info" sx={{ mb: 2 }}>
          <b>{m.name}</b> is running — <b>{fmtCountdown(m.cycle_ends_at, nowMs)}</b> left. We'll alert you when it's done.
        </Alert>
      ))}
      {myMachines.filter((m) => m.status === 'finished').map((m) => (
        <Alert key={m.code} icon={<Notifications fontSize="inherit" />}
          severity={new Date(m.collect_deadline) - nowMs < 5 * 60000 ? 'error' : 'warning'} sx={{ mb: 2 }}>
          <b>{m.name}</b> finished — collect within <b>{fmtCountdown(m.collect_deadline, nowMs)}</b> to avoid the RM1 penalty.
        </Alert>
      ))}
      {activePenalty && (
        <Alert icon={<Block fontSize="inherit" />} severity="error" sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" variant="outlined"
              onClick={async () => {
                try {
                  await api.post(`/penalties/${activePenalty.id}/pay/`, { method: 'wallet' });
                  setToast({ severity: 'success', msg: 'Penalty paid from your Campus Wallet.' });
                  load();
                } catch (e) {
                  setToast({ severity: 'error', msg: e?.response?.data?.detail || 'Payment failed.' });
                }
              }}>
              Pay Now
            </Button>
          }>
          Unpaid RM1 penalty ({activePenalty.machine_code}) — late collection charge.
        </Alert>
      )}
      {basketItems.filter((i) => !i.claimed_at).map((i) => (
        <Alert key={i.id} icon={<ShoppingBasket fontSize="inherit" />} severity="info" sx={{ mb: 2 }}
          action={
            <Button color="primary" size="small" variant="contained"
              onClick={() => claimBasketItem(i.id)}>
              I retrieved it
            </Button>
          }>
          Your laundry from <b>{i.machine}</b> was moved to <b>Holding Basket #{i.basket_number}</b>
          {i.notes ? ` (${i.notes})` : ''} — collect it from the counter.
        </Alert>
      ))}
      {data.my_queues.map((q) => (
        <Alert key={q.id} icon={<Timer fontSize="inherit" />} severity="info" sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => leaveQueue(q.machine_type)}>
              Leave queue
            </Button>
          }>
          You're #{q.position} in the {q.machine_type} queue{q.notified ? ' — your turn!' : ''}.
        </Alert>
      ))}

      <Box sx={{ display: 'flex', gap: 2.5, alignItems: 'flex-start',
        flexDirection: { xs: 'column', lg: 'row' } }}>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>

      {/* summary + filter chips + legend */}
      <Stack direction="row" alignItems="center" justifyContent="space-between"
        sx={{ mb: 1, flexWrap: 'wrap', gap: 1 }}>
        <Typography fontWeight={700}>
          {data.machines.filter((m) => m.status === 'available').length} of {data.machines.length} machines available
        </Typography>
        <Stack direction="row" spacing={0.8} useFlexGap flexWrap="wrap">
          {[
            ['all', 'All'], ['washer', 'Washers'], ['dryer', 'Dryers'], ['available', 'Available only'],
          ].map(([v, label]) => (
            <Chip key={v} label={label} size="small" variant={filter === v ? 'filled' : 'outlined'}
              color={filter === v ? 'primary' : 'default'} onClick={() => setFilter(v)} />
          ))}
        </Stack>
      </Stack>
      <StatusLegend />

      {/* machine sections */}
      {['washer', 'dryer'].map((type) => {
        const list = data.machines.filter((m) => m.machine_type === type)
          .filter((m) => filter === 'all' || filter === type
            || (filter === 'available' && m.status === 'available'));
        if (!list.length) return null;
        const cycle = type === 'washer' ? 45 : 35;
        const fee = list[0] ? Number(list[0].fee_rm) : (type === 'washer' ? 3 : 2);
        const feeLabel = `RM ${fee % 1 ? fee.toFixed(2) : fee}`;
        return (
          <Box key={type} mb={3}>
            <Stack direction="row" alignItems="center" spacing={1} mb={1.5}>
              <Typography variant="h6" component="h2">
                {type === 'washer' ? 'Washers' : 'Dryers'} ({cycle} min) — {feeLabel}
              </Typography>
              {allBusy(type) && !data.my_queues.some((q) => q.machine_type === type) && (
                <Button variant="outlined" size="small"
                  onClick={() => joinQueue(type)}>Join queue</Button>
              )}
            </Stack>
            <Grid container spacing={{ xs: 1.5, sm: 2 }}>
              {list.map((m) => (
                <Grid item xs={6} sm={4} md={2.4} sx={{ maxWidth: { md: '20%' } }} key={m.code}>
                  <MachineCard m={m} nowMs={nowMs} isMine={m.current_user === user.id}
                    queueWaiting={data.queue_counts?.[type] || 0}
                    allBusy={allBusy(type)}
                    justChanged={changedCodes.has(m.code)}
                    onBook={() => book(m)} onPay={() => setPayMachine(m)}
                    onCollect={() => collect(m)}
                    onJoinQueue={() => joinQueue(type)} />
                </Grid>
              ))}
            </Grid>
          </Box>
        );
      })}

      {/* vouchers progress */}
      <Card variant="outlined" sx={{ mt: 3, bgcolor: 'transparent' }}>
        <CardContent sx={{ py: 1.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <ConfirmationNumber sx={{ color: '#9A741A' }} />
          <Box sx={{ flexGrow: 1, minWidth: 180 }}>
            <Typography variant="body2" fontWeight={700}>
              {10 - data.uses_to_next_voucher} of 10 uses to your next RM1 voucher
            </Typography>
            <LinearProgress variant="determinate" value={(10 - data.uses_to_next_voucher) * 10}
              sx={{ mt: 0.5, '& .MuiLinearProgress-bar': { bgcolor: '#9A741A' } }} />
          </Box>
          {data.unclaimed_vouchers > 0 && (
            <Chip label={`${data.unclaimed_vouchers} voucher ready`} sx={{ bgcolor: '#FAF0D2', color: '#7A5405', fontWeight: 700 }} />
          )}
        </CardContent>
      </Card>

      </Box>{/* end left column */}

      {/* pricing companion: sticky on desktop, stacked on mobile */}
      <Box sx={{
        width: { lg: 300 }, flexShrink: 0,
        position: { lg: 'sticky' }, top: { lg: 124 },
        display: { xs: 'none', lg: 'block' },
      }}>
        <PricingTriangle />
        <Box mt={2} display={{ xs: 'none', lg: 'block' }}>
          <PeakHoursCard />
        </Box>
      </Box>
      </Box>{/* end two-column layout */}

      {/* mobile: pricing + peak hours stack below the grid */}
      <Box display={{ xs: 'block', lg: 'none' }} mt={2}>
        <PricingTriangle compact />
        <Box mt={2}>
          <PeakHoursCard compact />
        </Box>
      </Box>

      <FeedbackDialog
        open={!!feedback}
        onClose={() => setFeedback(null)}
        machineCode={feedback?.machineCode}
        usageId={feedback?.usageId}
        machineId={feedback?.machineId}
        onSubmit={async (payload) => { await api.post('/me/feedback/', payload); }}
      />
      <PaymentDialog machine={payMachine} onClose={() => setPayMachine(null)}
        onDone={(msg, sev) => { setPayMachine(null); setToast({ severity: sev || 'success', msg }); load(); }} />
      <Snackbar open={!!toast} autoHideDuration={5000} onClose={() => setToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={toast?.severity || 'info'} variant="filled" onClose={() => setToast(null)}
          sx={{ mb: { xs: 7, md: 0 } }}>{toast?.msg}</Alert>
      </Snackbar>

      {/* pop-up alerts */}
      <Dialog open={!!dialog} onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ bgcolor: 'primary.main', color: '#fff', display: 'flex', alignItems: 'center', gap: 1 }}>
          <Notifications /> {dialog?.type === 'cycle_end' ? 'Cycle finished' : 'Your turn'}
        </DialogTitle>
        <DialogContent sx={{ pt: 3 }}>
          <Alert severity={dialog?.type === 'cycle_end' ? 'warning' : 'success'}>{dialog?.msg}</Alert>
          {dialog?.type === 'cycle_end' && (
            <Typography variant="body2" color="text.secondary" mt={2}>
              Collect within 20 minutes to avoid the RM1 penalty.
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(null)}>Got it</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

function PaymentDialog({ machine, onClose, onDone }) {
  const [useVoucher, setUseVoucher] = useState(false);
  const [method, setMethod] = useState('fpx');
  const [combo, setCombo] = useState(false);
  const [wallet, setWallet] = useState(null);
  useEffect(() => { setUseVoucher(false); setCombo(false); }, [machine]);
  useEffect(() => {
    if (machine) {
      api.get('/me/wallet/').then(({ data }) => setWallet(data)).catch(() => {});
    }
  }, [machine]);
  const [busy, setBusy] = useState(false);
  const [hasVoucher, setHasVoucher] = useState(0);

  useEffect(() => {
    if (machine) {
      api.get('/me/vouchers/').then(({ data }) =>
        setHasVoucher(data.filter((v) => !v.used_at).length)).catch(() => {});
    }
  }, [machine]);

  const [payError, setPayError] = useState('');

  if (!machine) return null;

  const pay = async (fail) => {
    setBusy(true);
    setPayError('');
    try {
      const { data } = await api.post(`/machines/${machine.id}/pay/`, {
        method, use_voucher: useVoucher && hasVoucher > 0, fail,
        combo_dryer: combo && machine.machine_type === 'washer',
      });
      onDone(`Payment successful — ${machine.name} started. Reference ${data.payment.reference}.`, 'success');
    } catch (e) {
      // keep the dialog OPEN so the student can switch payment method
      setPayError(e?.response?.data?.detail || 'Payment failed. Try another method.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ bgcolor: 'primary.main', color: '#fff', display: 'flex', alignItems: 'center', gap: 1 }}>
        <Payment /> Pay & start
      </DialogTitle>
      <DialogContent sx={{ pt: 3 }}>
        <Stack spacing={2}>
          <Box>
            <Typography variant="body2" color="text.secondary">Machine</Typography>
            <Typography fontWeight={700}>{machine.name} · {machine.cycle_minutes} min</Typography>
          </Box>
          <FormControl fullWidth size="small">
            <InputLabel>Payment method</InputLabel>
            <Select value={method} label="Payment method" onChange={(e) => setMethod(e.target.value)}>
              <MenuItem value="wallet">
                Campus Wallet {wallet ? `(RM ${Number(wallet.balance).toFixed(2)})` : ''}
              </MenuItem>
              <MenuItem value="fpx">FPX Online Banking</MenuItem>
              <MenuItem value="ewallet">e-Wallet (Touch 'n Go / GrabPay)</MenuItem>
              <MenuItem value="card">Debit / Credit card</MenuItem>
            </Select>
          </FormControl>
          {machine.machine_type === 'washer' && (
            <FormControlLabel control={
              <Checkbox checked={combo} onChange={(e) => setCombo(e.target.checked)} />
            } label={
              <Typography variant="body2">
                Auto-queue for a Dryer (Wash + Dry Combo)
                <Typography variant="caption" color="text.secondary" display="block">
                  We hold a dryer for you about 10 minutes before the wash ends — no re-queuing.
                </Typography>
              </Typography>
            } />
          )}
          {hasVoucher > 0 && (
            <FormControlLabel control={<Checkbox checked={useVoucher}
              onChange={(e) => setUseVoucher(e.target.checked)} />} 
              label={<Typography variant="body2">Apply RM1 voucher ({hasVoucher} available)</Typography>} />
          )}
          <Alert severity="info" icon={<Favorite fontSize="small" />}>
            Fee: <b>RM{machine.fee_rm}</b>{useVoucher && hasVoucher > 0 ? ' − RM1 voucher' : ''} · a receipt is saved to your history.
          </Alert>
          {payError && <Alert severity="error">{payError}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={busy} onClick={() => pay(false)}>
          Pay RM{useVoucher && hasVoucher > 0 ? Math.max(0, machine.fee_rm - 1).toFixed(2) : machine.fee_rm}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
