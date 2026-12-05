import { useEffect, useMemo, useState } from 'react';
import {
  Box, Card, CardContent, Typography, Grid, Tabs, Tab, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, TablePagination, Chip,
  TextField, MenuItem, Stack, Button, LinearProgress, IconButton, Tooltip,
  Dialog, DialogTitle, DialogContent, DialogActions, Switch, Alert,
} from '@mui/material';
import {
  Download, People, Warning, ConfirmationNumber, TrendingUp, Block, Build,
  Search, Undo, VpnKey, Settings,
} from '@mui/icons-material';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement,
  BarElement, ArcElement, Tooltip as ChartTooltip, Legend, Filler,
} from 'chart.js';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import api from '../api';
import MachineCard, { StatusLegend } from '../components/MachineCard';
import PricingTriangle from '../components/PricingTriangle';
import FaultPhotoThumb from '../components/FaultPhotoThumb';
import { StarRating } from '../components/StarRating';
import { FeedbackOutlined, Star, StarBorder, ShoppingBasket } from '@mui/icons-material';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement,
  BarElement, ArcElement, ChartTooltip, Legend, Filler);

const CHART_COLORS = ['#2178BC', '#0E7C78', '#B37F0A', '#64748B', '#7451CE', '#AB2E5E'];

const fmtDT = (iso) => iso ? new Date(iso).toLocaleString([], {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
}) : '—';

export default function AdminDashboard() {
  const [tab, setTab] = useState(0); // 0 overview | 1 login | 2 machines | 3 users | 4 penalties | 5 vouchers | 6 faults | 7 audit
  return (
    <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1200, mx: 'auto' }}>
      <Typography variant="h5" fontWeight={800} mb={2.5}>Owner Dashboard</Typography>
      <Card variant="outlined" sx={{ borderRadius: 3, mb: 3 }}>
        <Tabs value={tab} onChange={(e, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
          <Tab label="Overview" icon={<TrendingUp />} iconPosition="start" />
          <Tab label="Login Activity" icon={<VpnKey />} iconPosition="start" />
          <Tab label="Machines" icon={<Settings />} iconPosition="start" />
          <Tab label="Users" icon={<People />} iconPosition="start" />
          <Tab label="Penalties" icon={<Warning />} iconPosition="start" />
          <Tab label="Vouchers" icon={<ConfirmationNumber />} iconPosition="start" />
          <Tab label="Faults" icon={<Build />} iconPosition="start" />
          <Tab label="Holding Basket" icon={<ShoppingBasket />} iconPosition="start" />
          <Tab label="Feedback" icon={<FeedbackOutlined />} iconPosition="start" />
          <Tab label="Audit Log" icon={<Undo />} iconPosition="start" />
        </Tabs>
      </Card>
      {tab === 0 && <Overview />}
      {tab === 1 && <LoginActivityTable />}
      {tab === 2 && <MachinesAdmin />}
      {tab === 3 && <UsersAdmin />}
      {tab === 4 && <PenaltiesAdmin />}
      {tab === 5 && <VouchersAdmin />}
      {tab === 6 && <FaultsAdmin />}
      {tab === 7 && <BasketLogTab />}
      {tab === 8 && <FeedbackTab />}
      {tab === 9 && <AuditLogTab />}
    </Box>
  );
}

/* ---------------- overview ---------------- */

function Overview() {
  const [data, setData] = useState(null);
  const [board, setBoard] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());
  useEffect(() => {
    api.get('/admin/dashboard/').then(({ data }) => setData(data)).catch(() => {});
    const loadBoard = () => api.get('/board/').then(({ data }) => setBoard(data)).catch(() => {});
    loadBoard();
    const poll = setInterval(loadBoard, 8000);
    const clock = setInterval(() => setNowMs(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(clock); };
  }, []);

  const [oooError, setOooError] = useState('');
  const markOOO = async (m) => {
    setOooError('');
    try {
      await api.post('/faults/report/', {
        machine: m.id, kind: 'faulty',
        description: 'Marked out of order by owner from the live panel.',
      });
    } catch (e) {
      setOooError(e?.response?.data?.detail || 'Could not mark the machine out of order.');
    }
    api.get('/board/').then(({ data }) => setBoard(data)).catch(() => {});
  };

  if (!data) return <LinearProgress sx={{ mt: 4 }} />;

  const { cards, charts } = data;
  const kpis = [
    ['Uses today', cards.uses_today, <TrendingUp />],
    ['Utilisation', `${cards.utilisation_pct}%`, <Settings />],
    ['Penalties (RM)', cards.penalties_rm.toFixed(2), <Warning />],
    ['Vouchers issued', cards.vouchers_issued, <ConfirmationNumber />],
    ['Open faults', cards.open_faults, <Build />],
    ['Students', cards.students, <People />],
  ];

  const baseOpts = {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: { x: { grid: { display: false } }, y: { beginAtZero: true } },
  };

  return (
    <Box>
      <Grid container spacing={2} mb={3}>
        {kpis.map(([label, value, icon]) => (
          <Grid item xs={6} sm={4} md={2} key={label}>
            <Card variant="outlined" sx={{ borderRadius: 3, height: '100%' }}>
              <CardContent sx={{ py: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center" color="text.secondary">
                  {icon}
                  <Typography variant="caption" fontWeight={700}>{label}</Typography>
                </Stack>
                <Typography variant="h5" fontWeight={800} mt={0.5}>{value}</Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      {oooError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setOooError('')}>{oooError}</Alert>}
      <Grid container spacing={2} mb={3}>
        <Grid item xs={12} md={8}>
      {board && (
        <Card variant="outlined" sx={{ borderRadius: 3, mb: 0 }}>
          <CardContent>
            <Stack direction="row" alignItems="center" spacing={1} mb={1}>
              <Typography fontWeight={700} fontSize={14}>Live machine status</Typography>
              <Box sx={{ flexGrow: 1 }} />
              <Typography variant="caption" color="text.secondary">
                {board.machines.filter((m) => m.status === 'available').length} of {board.machines.length} available
              </Typography>
            </Stack>
            <StatusLegend />
            <Grid container spacing={{ xs: 1.5, sm: 2 }}>
              {board.machines.map((m) => (
                <Grid item xs={6} sm={4} md={2} key={m.code}>
                  <MachineCard m={m} nowMs={nowMs} readOnly onMarkOOO={markOOO} />
                </Grid>
              ))}
            </Grid>
          </CardContent>
        </Card>
      )}
        </Grid>
        <Grid item xs={12} md={4}>
          <PricingTriangle />
        </Grid>
      </Grid>

      <Grid container spacing={2}>
        <Grid item xs={12} md={7}>
          <ChartCard title="Usage per day (14 days)" height={230}>
            <Bar data={{
              labels: charts.usage_per_day.labels,
              datasets: [{ data: charts.usage_per_day.values, backgroundColor: CHART_COLORS[0], borderRadius: 4 }],
            }} options={baseOpts} />
          </ChartCard>
        </Grid>
        <Grid item xs={12} md={5}>
          <ChartCard title="Peak hours (14 days)" height={230}>
            <Bar data={{
              labels: charts.peak_hours.labels,
              datasets: [{ data: charts.peak_hours.values, backgroundColor: CHART_COLORS[1], borderRadius: 4 }],
            }} options={baseOpts} />
          </ChartCard>
        </Grid>
        <Grid item xs={12} md={6}>
          <ChartCard title="Utilisation per machine" height={240}>
            <Bar data={{
              labels: charts.per_machine.map((m) => m.code),
              datasets: [{
                data: charts.per_machine.map((m) => m.uses),
                backgroundColor: charts.per_machine.map((m) =>
                  m.status === 'out_of_order' ? CHART_COLORS[5] : CHART_COLORS[4]),
                borderRadius: 4,
              }],
            }} options={{
              ...baseOpts,
              plugins: { legend: { display: true, position: 'bottom',
                labels: { generateLabels: () => [
                  { text: 'Healthy', fillStyle: CHART_COLORS[4], strokeStyle: CHART_COLORS[4] },
                  { text: 'Out of order', fillStyle: CHART_COLORS[5], strokeStyle: CHART_COLORS[5] },
                ] } } },
            }} />
          </ChartCard>
        </Grid>
        <Grid item xs={12} md={6}>
          <ChartCard title="Queue activity trend" height={240}>
            <Line data={{
              labels: charts.queue_trend.map((q) => q.day),
              datasets: [{
                data: charts.queue_trend.map((q) => q.joins),
                borderColor: CHART_COLORS[2], backgroundColor: 'rgba(179,127,10,.12)',
                fill: true, tension: 0.35, pointRadius: 2,
              }],
            }} options={baseOpts} />
          </ChartCard>
        </Grid>
      </Grid>
    </Box>
  );
}

function ChartCard({ title, height, children }) {
  return (
    <Card variant="outlined" sx={{ borderRadius: 3, height: '100%' }}>
      <CardContent>
        <Typography fontWeight={700} fontSize={14} mb={2}>{title}</Typography>
        <Box sx={{ height }}>{children}</Box>
      </CardContent>
    </Card>
  );
}

/* ---------------- login activity ---------------- */

const ACTION_LABEL = {
  login: 'Login', failed_login: 'Failed Login', signup: 'Sign Up',
  logout: 'Logout', auto_logout: 'Auto Logout', lockout: 'Account Locked',
};

function LoginActivityTable() {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [action, setAction] = useState('');
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('');
  const [page, setPage] = useState(0);

  const load = () => {
    const params = {};
    if (q) params.q = q;
    if (role) params.role = role;
    if (action) params.action = action;
    if (status) params.status = status;
    if (date) params.date = date;
    api.get('/admin/login-activity/', { params }).then(({ data }) => setRows(data)).catch(() => setRows([]));
  };
  useEffect(() => { load(); }, [q, role, action, status, date]);

  if (!rows) return <LinearProgress sx={{ mt: 4 }} />;

  const exportUrl = () => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (role) params.set('role', role);
    if (action) params.set('action', action);
    if (status) params.set('status', status);
    if (date) params.set('date', date);
    params.set('export', 'csv');
    return `/api/admin/login-activity/?${params}`;
  };

  return (
    <Box>
      <Stack direction="row" spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap' }} alignItems="center">
        <TextField size="small" placeholder="Search user / IP / device" value={q}
          onChange={(e) => { setPage(0); setQ(e.target.value); }} sx={{ minWidth: 240 }}
          InputProps={{ startAdornment: <Search fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} /> }} />
        <FilterSelect label="Role" value={role} onChange={(v) => { setPage(0); setRole(v); }}
          options={['', 'student', 'owner', 'crew']} />
        <FilterSelect label="Action" value={action} onChange={(v) => { setPage(0); setAction(v); }}
          options={['', ...Object.keys(ACTION_LABEL)]} labelKey={(k) => ACTION_LABEL[k] || 'All'} />
        <FilterSelect label="Status" value={status} onChange={(v) => { setPage(0); setStatus(v); }}
          options={['', 'success', 'failed', 'locked']} />
        <TextField size="small" type="date" label="Date" value={date}
          onChange={(e) => { setPage(0); setDate(e.target.value); }} sx={{ width: 160 }}
          InputLabelProps={{ shrink: true }} />
        <Box sx={{ flexGrow: 1 }} />
        <Button variant="outlined" startIcon={<Download />} href={exportUrl()}
          download component="a" size="small">
          Export CSV
        </Button>
      </Stack>

      <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>User</TableCell>
              <TableCell>Role</TableCell>
              <TableCell>Action</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Date & Time</TableCell>
              <TableCell>IP Address</TableCell>
              <TableCell>Device / Browser</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.slice(page * 25, page * 25 + 25).map((r) => (
              <TableRow key={r.id}>
                <TableCell sx={{ fontWeight: 600 }}>{r.username}</TableCell>
                <TableCell>{r.role || '—'}</TableCell>
                <TableCell>{ACTION_LABEL[r.action] || r.action}</TableCell>
                <TableCell>
                  <Chip size="small" label={r.status}
                    color={r.status === 'success' ? 'success' : r.status === 'failed' ? 'error' : 'warning'} />
                </TableCell>
                <TableCell>{fmtDT(r.timestamp)}</TableCell>
                <TableCell sx={{ fontFamily: 'monospace' }}>{r.ip_address || '—'}</TableCell>
                <TableCell>
                  <Typography variant="caption" sx={{
                    display: 'block', maxWidth: 260, overflow: 'hidden',
                    textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>{r.device || '—'}</Typography>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <TablePagination component="div" count={rows.length} rowsPerPage={25}
          page={page} onPageChange={(e, p) => setPage(p)} rowsPerPageOptions={[25]} />
      </TableContainer>
    </Box>
  );
}

function FilterSelect({ label, value, onChange, options, labelKey }) {
  return (
    <TextField select size="small" label={label} value={value} sx={{ minWidth: 130 }}
      onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <MenuItem key={o} value={o}>{labelKey ? (labelKey(o) || 'All') : (o || 'All')}</MenuItem>
      ))}
    </TextField>
  );
}

/* ---------------- machines ---------------- */

function MachinesAdmin() {
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = () => api.get('/admin/machines/').then(({ data }) => setRows(data)).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  if (!rows) return <LinearProgress sx={{ mt: 4 }} />;

  return (
    <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Code</TableCell><TableCell>Name</TableCell><TableCell>Type</TableCell>
            <TableCell>Status</TableCell><TableCell align="right">Cycle (min)</TableCell>
            <TableCell align="right">Fee</TableCell><TableCell align="right">Actions</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((m) => (
            <TableRow key={m.id}>
              <TableCell sx={{ fontWeight: 700 }}>{m.code}</TableCell>
              <TableCell>{m.name}</TableCell>
              <TableCell>{m.machine_type}</TableCell>
              <TableCell>
                <Chip size="small" label={m.status.replace('_', ' ')}
                  color={m.status === 'available' ? 'success' : m.status === 'out_of_order' ? 'error' : 'default'} />
              </TableCell>
              <TableCell align="right">{m.cycle_minutes}</TableCell>
              <TableCell align="right">RM{m.fee_rm}</TableCell>
              <TableCell align="right">
                <Button size="small" onClick={() => setEdit(m)}>Edit</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <EditMachineDialog machine={edit} onClose={() => setEdit(null)} onSaved={load} />
    </TableContainer>
  );
}

function EditMachineDialog({ machine, onClose, onSaved }) {
  const [form, setForm] = useState({});
  const [err, setErr] = useState('');
  useEffect(() => {
    if (machine) {
      setErr('');
      setForm({ cycle_minutes: machine.cycle_minutes, fee_rm: machine.fee_rm, status: machine.status });
    }
  }, [machine]);
  if (!machine) return null;

  const save = async () => {
    try {
      await api.patch(`/admin/machines/${machine.id}/`, form);
      onSaved(); onClose();
    } catch (e) {
      setErr(e?.response?.data?.detail || 'Save failed.');
    }
  };

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Edit {machine.code}</DialogTitle>
      <DialogContent sx={{ pt: 2 }}>
        <Stack spacing={2}>
          {err && <Alert severity="error">{err}</Alert>}
          <TextField label="Cycle duration (minutes)" type="number" fullWidth value={form.cycle_minutes || ''}
            onChange={(e) => setForm({ ...form, cycle_minutes: e.target.value })} />
          <TextField label="Fee (RM)" type="number" fullWidth value={form.fee_rm ?? ''}
            onChange={(e) => setForm({ ...form, fee_rm: e.target.value })} />
          <TextField select label="Status" fullWidth value={form.status || ''}
            onChange={(e) => setForm({ ...form, status: e.target.value })}
            helperText="Manual status is limited to safe values; cycle transitions are engine-driven">
            {['available', 'out_of_order', 'unknown'].map((s) => (
              <MenuItem key={s} value={s}>{s.replace('_', ' ')}</MenuItem>
            ))}
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={save}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

/* ---------------- users ---------------- */

function UsersAdmin() {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [tmpPw, setTmpPw] = useState('');
  const [userMsg, setUserMsg] = useState({ sev: 'success', msg: '' });
  useEffect(() => {
    api.get('/admin/students/', { params: q ? { q } : {} }).then(({ data }) => setRows(data)).catch(() => setRows([]));
  }, [q]);
  if (!rows) return <LinearProgress sx={{ mt: 4 }} />;

  const act = async (u, action) => {
    try {
      const { data } = await api.post(`/admin/users/${u.id}/action/`, { action });
      if (data.temp_password) {
        setUserMsg({ sev: 'success', msg: `${u.username}: temporary password ${data.temp_password}` });
        // refresh with the CURRENT search query preserved
        const { data: fresh } = await api.get('/admin/students/',
          { params: q ? { q } : {} });
        setRows(fresh);
      } else {
        setRows(rows.map((r) => (r.id === u.id ? data : r)));
        setUserMsg({ sev: 'success', msg: '' });
      }
    } catch (e) {
      setUserMsg({ sev: 'error', msg: e?.response?.data?.detail || 'Action failed.' });
    }
  };

  return (
    <Box>
      {(userMsg.msg || tmpPw) && (
  <Alert severity={userMsg.sev || 'success'} sx={{ mb: 2 }}
    onClose={() => { setUserMsg({ sev: 'success', msg: '' }); setTmpPw(''); }}>
    {userMsg.msg || tmpPw}
  </Alert>
)}
      <TextField size="small" placeholder="Search students" value={q} onChange={(e) => setQ(e.target.value)}
        sx={{ mb: 2, minWidth: 260 }} InputProps={{ startAdornment: <Search fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} /> }} />
      <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell><TableCell>Matric</TableCell><TableCell>Email</TableCell>
              <TableCell align="right">Uses</TableCell><TableCell>Account</TableCell><TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((u) => (
              <TableRow key={u.id}>
                <TableCell sx={{ fontWeight: 600 }}>{u.first_name} {u.last_name}</TableCell>
                <TableCell>{u.matric_number || '—'}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell align="right">{u.uses_count}</TableCell>
                <TableCell>
                  <Chip size="small" label={u.is_suspended ? 'Suspended' : 'Active'}
                    color={u.is_suspended ? 'error' : 'success'} />
                </TableCell>
                <TableCell align="right">
                  <Stack direction="row" spacing={1} justifyContent="flex-end">
                    <Button size="small" color={u.is_suspended ? 'success' : 'error'}
                      onClick={() => act(u, u.is_suspended ? 'activate' : 'suspend')}>
                      {u.is_suspended ? 'Activate' : 'Suspend'}
                    </Button>
                    <Tooltip title="Reset password"><Button size="small" onClick={() => act(u, 'reset_password')}>
                      <VpnKey fontSize="small" />
                    </Button></Tooltip>
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}

/* ---------------- penalties ---------------- */

function PenaltiesAdmin() {
  const [rows, setRows] = useState(null);
  const [reverse, setReverse] = useState(null);
  const [reason, setReason] = useState('');
  const load = () => api.get('/admin/penalties/').then(({ data }) => setRows(data)).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  if (!rows) return <LinearProgress sx={{ mt: 4 }} />;

  const doReverse = async () => {
    try {
      await api.post(`/admin/penalties/${reverse.id}/reverse/`, { reason });
      setReverse(null); setReason(''); load();
    } catch { /* detail shown by dialog */ }
  };

  return (
    <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Student</TableCell><TableCell>Machine</TableCell><TableCell>Charged</TableCell>
            <TableCell align="right">Amount</TableCell><TableCell>Status</TableCell><TableCell align="right">Actions</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((p) => (
            <TableRow key={p.id}>
              <TableCell>{p.student || '—'}</TableCell>
              <TableCell>{p.machine_code || '—'}</TableCell>
              <TableCell>{fmtDT(p.charged_at)}</TableCell>
              <TableCell align="right">RM{p.amount_rm}</TableCell>
              <TableCell>
                {p.reversed_at ? <Chip size="small" label="Reversed" /> :
                  p.paid ? <Chip size="small" label="Paid" color="success" /> :
                  <Chip size="small" label="Unpaid" color="error" />}
              </TableCell>
              <TableCell align="right">
                {!p.reversed_at && !p.paid && <Button size="small" onClick={() => setReverse(p)}>Reverse…</Button>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!reverse} onClose={() => setReverse(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Reverse penalty</DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <TextField label="Reason (logged)" fullWidth multiline rows={3} value={reason}
            onChange={(e) => setReason(e.target.value)}
            helperText="The student was charged RM1 for a late collection." />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setReverse(null)}>Cancel</Button>
          <Button variant="contained" disabled={!reason.trim()} onClick={doReverse}>Reverse penalty</Button>
        </DialogActions>
      </Dialog>
    </TableContainer>
  );
}

/* ---------------- vouchers & faults & audit ---------------- */

function VouchersAdmin() {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    api.get('/admin/vouchers/').then(({ data }) => setRows(data)).catch(() => setRows([]));
  }, []);
  if (!rows) return <LinearProgress sx={{ mt: 4 }} />;
  return (
    <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
      <Table size="small">
        <TableHead>
          <TableRow><TableCell>Code</TableCell><TableCell>Student</TableCell><TableCell>Issued</TableCell>
            <TableCell>Claimed</TableCell><TableCell>Used</TableCell><TableCell>Status</TableCell></TableRow>
        </TableHead>
        <TableBody>
          {rows.map((v) => (
            <TableRow key={v.id}>
              <TableCell sx={{ fontWeight: 700 }}>{v.code}</TableCell>
              <TableCell>{v.student || '—'}</TableCell>
              <TableCell>{fmtDT(v.issued_at)}</TableCell>
              <TableCell>{fmtDT(v.claimed_at)}</TableCell>
              <TableCell>{fmtDT(v.used_at)}</TableCell>
              <TableCell>{v.used_at ? <Chip size="small" label="Used" /> :
                <Chip size="small" label="Available" color="warning" />}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function FaultsAdmin() {
  const [rows, setRows] = useState(null);
  const [crew, setCrew] = useState([]);
  const load = () => api.get('/admin/faults/').then(({ data }) => setRows(data)).catch(() => setRows([]));
  useEffect(() => {
    load();
    api.get('/admin/crew/').then(({ data }) => setCrew(data)).catch(() => {});
  }, []);
  if (!rows) return <LinearProgress sx={{ mt: 4 }} />;

  const assign = async (f, crewId) => {
    await api.post(`/admin/faults/${f.id}/assign/`, { crew_id: crewId }).catch(() => {});
    load();
  };

  return (
    <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
      <Table size="small">
        <TableHead>
          <TableRow><TableCell>Machine</TableCell><TableCell>Photo</TableCell><TableCell>Kind</TableCell><TableCell>Description</TableCell>
            <TableCell>Reporter</TableCell><TableCell>Status</TableCell><TableCell>Assigned</TableCell><TableCell align="right">Assign to</TableCell></TableRow>
        </TableHead>
        <TableBody>
          {rows.map((f) => (
            <TableRow key={f.id}>
              <TableCell sx={{ fontWeight: 700 }}>{f.machine_code}</TableCell>
              <TableCell>
                {f.photo ? <FaultPhotoThumb src={f.photo} alt={`Fault photo for ${f.machine_code}`} size={44} /> : '—'}
              </TableCell>
              <TableCell>{f.kind_label || f.kind}</TableCell>
              <TableCell sx={{ maxWidth: 260 }}>{f.description}</TableCell>
              <TableCell>{f.reporter || '—'}</TableCell>
              <TableCell>
                <Chip size="small" label={f.status.replace('_', ' ')}
                  color={f.status === 'resolved' ? 'success' : f.status === 'open' ? 'error' : 'warning'} />
              </TableCell>
              <TableCell>{f.assignee || '—'}</TableCell>
              <TableCell align="right">
                {f.status !== 'resolved' && (
                  <TextField select size="small" value={f.assigned_to || ''} sx={{ minWidth: 140 }}
                    onChange={(e) => assign(f, e.target.value)} label="Crew">
                    {crew.map((c) => <MenuItem key={c.id} value={c.id}>{c.first_name || c.username}</MenuItem>)}
                  </TextField>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function AuditLogTab() {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    api.get('/admin/audit/').then(({ data }) => setRows(data)).catch(() => setRows([]));
  }, []);
  if (!rows) return <LinearProgress sx={{ mt: 4 }} />;
  return (
    <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
      <Table size="small">
        <TableHead>
          <TableRow><TableCell>Actor</TableCell><TableCell>Action</TableCell>
            <TableCell>Target</TableCell><TableCell>Details</TableCell><TableCell>When</TableCell></TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell sx={{ fontWeight: 600 }}>{r.actor || '—'}</TableCell>
              <TableCell>{r.action}</TableCell>
              <TableCell>{r.target}</TableCell>
              <TableCell sx={{ maxWidth: 300 }}>{r.details}</TableCell>
              <TableCell>{fmtDT(r.timestamp)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}


function BasketLogTab() {
  const [rows, setRows] = useState(null);
  const load = () => api.get('/basket/').then(({ data }) => setRows(data)).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  if (!rows) return <LinearProgress sx={{ mt: 4 }} />;
  return (
    <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Basket</TableCell><TableCell>Machine</TableCell><TableCell>Student</TableCell>
            <TableCell>Moved by</TableCell><TableCell>Moved at</TableCell><TableCell>Notes</TableCell>
            <TableCell>Status</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell sx={{ fontWeight: 700 }}>#{r.basket_number}</TableCell>
              <TableCell>{r.machine || '—'}</TableCell>
              <TableCell>{r.user}</TableCell>
              <TableCell>{r.moved_by || '—'}</TableCell>
              <TableCell>{fmtDT(r.moved_at)}</TableCell>
              <TableCell sx={{ maxWidth: 200 }}>{r.notes || '—'}</TableCell>
              <TableCell>
                {r.claimed_at
                  ? <Chip size="small" label="Retrieved" color="success" />
                  : <Chip size="small" label="In basket" color="warning" />}
              </TableCell>
            </TableRow>
          ))}
          {!rows.length && (
            <TableRow><TableCell colSpan={7} align="center" color="text.secondary">
              The holding basket is empty.
            </TableCell></TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}


function FeedbackTab() {
  const [data, setData] = useState(null);
  useEffect(() => {
    api.get('/admin/feedback/').then(({ data }) => setData(data)).catch(() => setData({ items: [] }));
  }, []);
  if (!data) return <LinearProgress sx={{ mt: 4 }} />;

  const { stats = {}, items = [] } = data;
  return (
    <Box>
      <Grid container spacing={2} mb={3}>
        <Grid item xs={6} sm={3}>
          <Card variant="outlined" sx={{ borderRadius: 3 }}>
            <CardContent sx={{ py: 2 }}>
              <Stack direction="row" spacing={1} alignItems="center" color="text.secondary">
                <FeedbackOutlined fontSize="small" />
                <Typography variant="caption" fontWeight={700}>Average rating</Typography>
              </Stack>
              <Stack direction="row" spacing={1} alignItems="center" mt={0.5}>
                <Typography variant="h5" fontWeight={800}>{stats.total ? stats.average : '—'}</Typography>
                <Star sx={{ color: '#B37F0A', fontSize: 22 }} />
                <Typography variant="caption" color="text.secondary">/ 5</Typography>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Card variant="outlined" sx={{ borderRadius: 3 }}>
            <CardContent sx={{ py: 2 }}>
              <Stack direction="row" spacing={1} alignItems="center" color="text.secondary">
                <FeedbackOutlined fontSize="small" />
                <Typography variant="caption" fontWeight={700}>Total feedback</Typography>
              </Stack>
              <Typography variant="h5" fontWeight={800} mt={0.5}>{stats.total ?? 0}</Typography>
            </CardContent>
          </Card>
        </Grid>
        {[5, 4].map((n) => (
          <Grid item xs={6} sm={3} key={n}>
            <Card variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent sx={{ py: 2 }}>
                <Stack direction="row" spacing={0.5} alignItems="center">
                  <Typography variant="caption" fontWeight={700} color="text.secondary">{n} star</Typography>
                  <Star sx={{ color: '#B37F0A', fontSize: 16 }} />
                </Stack>
                <Typography variant="h5" fontWeight={800} mt={0.5}>
                  {stats.by_rating?.[String(n)] ?? 0}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Student</TableCell><TableCell>Machine</TableCell><TableCell>Rating</TableCell>
              <TableCell>Comment</TableCell><TableCell>When</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((f) => (
              <TableRow key={f.id}>
                <TableCell sx={{ fontWeight: 600 }}>{f.username || '—'}</TableCell>
                <TableCell>{f.machine_code || '—'}</TableCell>
                <TableCell><StarRating value={f.rating} readOnly size={20} /></TableCell>
                <TableCell sx={{ maxWidth: 300 }}>{f.comment || '—'}</TableCell>
                <TableCell>{fmtDT(f.created_at)}</TableCell>
              </TableRow>
            ))}
            {!items.length && (
              <TableRow><TableCell colSpan={5} align="center">
                <Typography color="text.secondary" variant="body2" py={2}>
                  No feedback yet. Students are asked to rate each completed cycle.
                </Typography>
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
