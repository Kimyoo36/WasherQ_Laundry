import { useEffect, useState } from 'react';
import {
  Box, Card, CardContent, TextField, Button, Typography, Link, Checkbox,
  FormControlLabel, InputAdornment, IconButton, Alert, Divider, Stack, Tooltip,
  LinearProgress, Avatar, useMediaQuery, Chip, Grid,
} from '@mui/material';
import {
  Visibility, VisibilityOff, LocalLaundryService, AdminPanelSettings,
  School, ArrowBack, CheckCircle, Timer, GridOn, Dry, ReportProblem,
  LightMode, DarkMode,
} from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../auth';
import { STATUS_DOTS } from '../components/MachineCard';
import PricingTriangle from '../components/PricingTriangle';
import { alpha } from '@mui/material/styles';

// mode: 'login' | 'signup' | 'admin'
export default function LoginPage({ flash, dark, onToggleDark }) {
  const [mode, setMode] = useState('login');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const wide = useMediaQuery((t) => t.breakpoints.up('md'));

  // login form
  const [loginForm, setLoginForm] = useState({ username: '', password: '', remember: false });
  // signup form + inline field errors
  const [signupForm, setSignupForm] = useState({
    first_name: '', matric_number: '', email: '', password: '', confirm_password: '', pdpa: false,
  });
  const [fieldErrors, setFieldErrors] = useState({});

  // live mini preview of the laundry room
  useEffect(() => {
    api.get('/public/board/').then(({ data }) => setPreview(data)).catch(() => {});
    api.get('/public/demo-accounts/').then(({ data }) => setDemo(data)).catch(() => {});
  }, []);
  const [demo, setDemo] = useState(null);
  const [demoPicked, setDemoPicked] = useState('');

  const go = (redirect) => navigate(redirect, { replace: true });

  async function submitLogin(admin = false) {
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post('/auth/login/', { ...loginForm, admin });
      setUser(data.user);
      go(data.redirect);
    } catch (e) {
      setError(e?.response?.data?.detail || 'Login failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function validateSignup() {
    const errs = {};
    const f = signupForm;
    if (!f.first_name.trim()) errs.first_name = 'Full name is required.';
    if (!f.matric_number.trim()) errs.matric_number = 'Student / Matric ID is required.';
    else if (!/^[A-Z0-9][A-Z0-9/-]{3,19}$/i.test(f.matric_number.trim()))
      errs.matric_number = 'Student / Matric ID must be 4 to 20 letters or numbers (e.g. A187001, 2023123456, or A21EC0012).';
    if (!f.email.trim()) errs.email = 'University email is required.';
    else if (!/^[^@\s]+@(([a-z0-9-]+\.)+(edu(\.[a-z]{2})?|ac\.[a-z]{2})|([a-z0-9-]+\.)*(usm|utm|unimas|upnm)\.my)$/i.test(f.email.trim()))
      errs.email = 'Use a valid university student email (e.g. @siswa.ukm.edu.my, @student.usm.my, @university.edu, or @university.ac.uk).';
    if (!f.password) errs.password = 'Password is required.';
    else if (f.password.length < 8) errs.password = 'At least 8 characters.';
    else if (!/[A-Z]/.test(f.password) || !/[0-9]/.test(f.password))
      errs.password = 'Include an uppercase letter and a number.';
    if (f.confirm_password !== f.password) errs.confirm_password = 'Passwords do not match.';
    if (!f.pdpa) errs.pdpa = 'Please consent to the PDPA notice to continue.';
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  const pwStrength = () => {
    const p = signupForm.password;
    let s = 0;
    if (p.length >= 8) s++;
    if (/[A-Z]/.test(p)) s++;
    if (/[0-9]/.test(p)) s++;
    if (/[^A-Za-z0-9]/.test(p)) s++;
    return s;
  };

  async function submitSignup() {
    setError('');
    if (!validateSignup()) return;
    setBusy(true);
    try {
      const payload = { ...signupForm, email: signupForm.email.trim().toLowerCase(),
        matric_number: signupForm.matric_number.trim().toUpperCase() };
      delete payload.pdpa;
      const { data } = await api.post('/auth/register/', { ...payload, pdpa_consent: true });
      setUser(data.user);
      go(data.redirect);
    } catch (e) {
      const d = e?.response?.data || {};
      const msg = typeof d === 'object' && !d.detail
        ? Object.entries(d).map(([k, v]) => `${k.replace('_', ' ')}: ${Array.isArray(v) ? v.join(' ') : v}`).join(' · ')
        : d.detail || 'Registration failed.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  const sx = { mb: 2.75 };

  return (
    <Box minHeight="100vh" sx={{
      display: 'flex', flexDirection: 'column',
      background: (t) => `linear-gradient(180deg, ${t.palette.background.paper} 0%, ${t.palette.background.default} 100%)`,
    }}>
      {/* ---------- top nav ---------- */}
      <Box component="header" sx={{ px: { xs: 2, md: 4 }, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Tooltip title={dark ? 'Light mode' : 'Dark mode'}>
          <IconButton onClick={onToggleDark} aria-label="Toggle dark mode">
            {dark ? <LightMode /> : <DarkMode />}
          </IconButton>
        </Tooltip>
        <Box component="img" src="/favicon.png" alt="Online Laundry UKM logo"
          sx={{ width: 44, height: 44, borderRadius: '50%', flexShrink: 0,
            border: 1, borderColor: 'divider' }} />
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography fontWeight={700} noWrap sx={{ fontSize: { xs: 13, md: 17 } }}>
            Online Laundry Universiti Kebangsaan Malaysia
          </Typography>
          <Box sx={{ minWidth: 0, maxWidth: { xs: 168, sm: 260 }, overflow: 'hidden' }}>
            <Typography variant="caption" color="text.secondary" noWrap
              sx={{ display: 'block' }}>
              Campus laundry room · real-time machine status
            </Typography>
          </Box>
        </Box>
        {mode !== 'admin' ? (
          <Button
            variant={wide ? 'outlined' : 'text'}
            color="primary"
            startIcon={<AdminPanelSettings />}
            onClick={() => { setMode('admin'); setError(''); }}
            sx={{ flexShrink: 0, fontWeight: 700 }}
          >
            {wide ? 'Login as Admin' : 'Admin'}
          </Button>
        ) : (
          <Button
            variant="text" startIcon={<ArrowBack />}
            onClick={() => { setMode('login'); setError(''); }}
            sx={{ flexShrink: 0, fontWeight: 700 }}
          >
            {wide ? 'Back to Student Login' : 'Back'}
          </Button>
        )}
      </Box>

      <Box sx={{ display: 'flex', flexGrow: 1, alignItems: 'center', justifyContent: 'center',
        px: 2, pb: 6, flexDirection: { xs: 'column', md: 'row' }, gap: { xs: 4, md: 10 } }}>

        {/* ---------- left: welcome + live preview ---------- */}
        <Box sx={{ maxWidth: 460, width: '100%', minWidth: 0,
          display: { xs: mode !== 'login' ? 'none' : 'block', md: 'block' },
          textAlign: { xs: 'center', md: 'left' } }}>
          <Typography variant="h4" fontWeight={800} mb={1.5} sx={{ fontSize: { xs: '1.6rem', md: '2.125rem' } }}>
            Skip the queue,<br />not the laundry.
          </Typography>
          <Typography color="text.secondary" mb={3}>
            Check live machine status, book washers and dryers, pay the wash fee and get
            an alert the moment your cycle ends — all from your phone.
          </Typography>
          <Card variant="outlined" sx={{ bgcolor: (t) => alpha(t.palette.primary.main, 0.04) }}>
            <CardContent>
              <Stack direction="row" alignItems="center" gap={1} mb={2}>
                <GridOn color="primary" />
                <Typography fontWeight={700} fontSize={15}>Live room preview</Typography>
              </Stack>
              <Stack direction="row" spacing={2} mb={2.5}>
                <PreviewStat icon={<LocalLaundryService />} label="Washers"
                  value={preview ? `${preview.washers_available} / ${preview.washers}` : '—'} />
                <PreviewStat icon={<Dry />} label="Dryers"
                  value={preview ? `${preview.dryers_available} / ${preview.dryers}` : '—'} />
              </Stack>
              {preview?.machines && (
                <Box sx={{ mb: 1, display: 'block', width: '100%', maxWidth: '100%',
                  overflowX: 'auto', overflowY: 'hidden',
                  '&::-webkit-scrollbar': { height: 4 },
                  '&::-webkit-scrollbar-thumb': { bgcolor: 'divider', borderRadius: 2 } }}>
                  <Box component="table" sx={{
                    borderCollapse: 'collapse', mx: 'auto', display: 'table',
                    tableLayout: 'fixed', width: 'max-content' }}>
                    <Box component="tbody">
                      <PreviewRow label="Upper (Washers)"
                        cells={preview.machines.filter((m) => m.machine_type === 'washer')} />
                      <PreviewRow label="Lower (Dryers)"
                        cells={preview.machines.filter((m) => m.machine_type === 'dryer')} />
                    </Box>
                  </Box>
                </Box>
              )}
              <Stack direction="row" spacing={1} alignItems="center">
                <Timer sx={{ fontSize: 16, color: 'text.secondary' }} />
                <Typography variant="caption" color="text.secondary">
                  Read-only preview — log in to book. Updated {preview ? 'live' : '…'}
                </Typography>
              </Stack>
            </CardContent>
          </Card>
          <Box mt={2.5} display={{ xs: 'none', md: 'block' }}>
            <PricingTriangle compact />
          </Box>
          <Stack direction="row" spacing={{ xs: 1.5, md: 2.5 }} mt={3} flexWrap="wrap"
            useFlexGap justifyContent={{ xs: 'flex-start', md: 'flex-start' }}>
            <Feature icon={<CheckCircle color="success" />} text="No more wasted trips" />
            <Feature icon={<ReportProblem color="error" />} text="Report faulty machines" />
            <Feature icon={<School color="primary" />} text="RM1 voucher every 10th use" />
          </Stack>
        </Box>

        {/* ---------- right: the card ---------- */}
        <Card elevation={6} sx={{ width: '100%', maxWidth: 420, borderRadius: 4, minWidth: 0 }}>
          <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {notice && <Alert severity="info" sx={{ mb: 2 }}>{notice}</Alert>}
            {flash && !error && <Alert severity="info" sx={{ mb: 2 }}>{flash}</Alert>}

            {mode === 'login' && <>
              <Typography variant="h5" fontWeight={800} mb={1}>Student Login</Typography>
              <Typography color="text.secondary" variant="body2" mb={4}>
                Use your matric number or UKM email.
              </Typography>
              <TextField label="Matric Number or Email" fullWidth sx={sx} autoComplete="username"
                value={loginForm.username}
                onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && submitLogin(false)} />
              <TextField label="Password" fullWidth type={showPassword ? 'text' : 'password'} sx={sx}
                autoComplete="current-password"
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && submitLogin(false)}
                InputProps={{
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'} edge="end">
                        {showPassword ? <VisibilityOff /> : <Visibility />}
                      </IconButton>
                    </InputAdornment>
                  ),
                }} />
              <Stack direction="row" justifyContent="space-between" alignItems="center" mb={2.5}>
                <FormControlLabel control={
                  <Checkbox checked={loginForm.remember} size="small"
                    onChange={(e) => setLoginForm({ ...loginForm, remember: e.target.checked })} />
                } label={<Typography variant="body2">Remember me</Typography>} />
                <Link href="#" variant="body2" underline="hover"
                  onClick={(e) => { e.preventDefault(); setNotice('Password reset link has been sent to your university email (demo).'); }}>
                  Forgot password?
                </Link>
              </Stack>
              <Button variant="contained" size="large" fullWidth disabled={busy}
                onClick={() => submitLogin(false)}>
                Login
              </Button>
              <Divider sx={{ my: 2.5 }}><Typography variant="caption" color="text.secondary">OR</Typography></Divider>
              <Button variant="text" fullWidth onClick={() => { setMode('signup'); setError(''); }}>
                First time here? Sign Up
              </Button>
            </>}

            {mode === 'signup' && <>
              <Typography variant="h5" fontWeight={800} mb={0.5}>Create Account</Typography>
              <Typography color="text.secondary" variant="body2" mb={3}>
                Register with your UKM student details.
              </Typography>
              <Stack spacing={2}>
                <TextField label="Full Name" fullWidth value={signupForm.first_name}
                  error={!!fieldErrors.first_name} helperText={fieldErrors.first_name}
                  onChange={(e) => setSignupForm({ ...signupForm, first_name: e.target.value })} />
                <TextField label="Student / Matric ID" placeholder="A187001" fullWidth
                  value={signupForm.matric_number}
                  error={!!fieldErrors.matric_number} helperText={fieldErrors.matric_number}
                  onChange={(e) => setSignupForm({ ...signupForm, matric_number: e.target.value })} />
                <TextField label="University Email" placeholder="name@siswa.ukm.edu.my" fullWidth
                  value={signupForm.email}
                  error={!!fieldErrors.email} helperText={fieldErrors.email}
                  onChange={(e) => setSignupForm({ ...signupForm, email: e.target.value })} />
                <Box>
                  <TextField label="Password" fullWidth type={showPassword ? 'text' : 'password'}
                    value={signupForm.password}
                    error={!!fieldErrors.password} helperText={fieldErrors.password}
                    onChange={(e) => setSignupForm({ ...signupForm, password: e.target.value })}
                    InputProps={{
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton onClick={() => setShowPassword(!showPassword)} edge="end"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}>
                            {showPassword ? <VisibilityOff /> : <Visibility />}
                          </IconButton>
                        </InputAdornment>
                      ),
                    }} />
                  {signupForm.password && (
                    <Box sx={{ mt: 1 }}>
                      <LinearProgress variant="determinate" value={pwStrength() * 25}
                        color={pwStrength() >= 3 ? 'success' : pwStrength() === 2 ? 'warning' : 'error'} />
                      <Typography variant="caption" color="text.secondary">
                        {['Too weak', 'Weak', 'Okay', 'Good', 'Strong'][pwStrength()]} password
                      </Typography>
                    </Box>
                  )}
                </Box>
                <TextField label="Confirm Password" fullWidth type="password"
                  value={signupForm.confirm_password}
                  error={!!fieldErrors.confirm_password} helperText={fieldErrors.confirm_password}
                  onChange={(e) => setSignupForm({ ...signupForm, confirm_password: e.target.value })} />
                <FormControlLabel align="left" control={
                  <Checkbox checked={signupForm.pdpa} size="small"
                    onChange={(e) => setSignupForm({ ...signupForm, pdpa: e.target.checked })} />
                } label={
                  <Typography variant="body2" color={fieldErrors.pdpa ? 'error' : 'text.secondary'}>
                    I consent to the collection of my usage data under the Personal Data
                    Protection Act (PDPA) 2010 as described in the privacy notice.
                    {fieldErrors.pdpa ? ` — ${fieldErrors.pdpa}` : ''}
                  </Typography>
                } />
              </Stack>
              <Button variant="contained" size="large" fullWidth sx={{ mt: 3 }} disabled={busy}
                onClick={submitSignup}>
                Create Account
              </Button>
              <Button variant="text" fullWidth sx={{ mt: 1.5 }}
                onClick={() => { setMode('login'); setError(''); }}>
                Already have an account? Login
              </Button>
            </>}

            {mode === 'admin' && <>
              <Typography variant="h5" fontWeight={800} mb={1}>Admin Login</Typography>
              <Typography color="text.secondary" variant="body2" mb={4}>
                For the Owner and Maintenance Crew only. Accounts are created by the owner.
              </Typography>
              <TextField label="Admin Email" fullWidth sx={sx} autoComplete="username"
                value={loginForm.username}
                onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && submitLogin(true)} />
              <TextField label="Password" fullWidth type={showPassword ? 'text' : 'password'} sx={sx}
                autoComplete="current-password"
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && submitLogin(true)}
                InputProps={{
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton onClick={() => setShowPassword(!showPassword)} edge="end"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}>
                        {showPassword ? <VisibilityOff /> : <Visibility />}
                      </IconButton>
                    </InputAdornment>
                  ),
                }} />
              <Button variant="contained" size="large" fullWidth disabled={busy}
                onClick={() => submitLogin(true)} startIcon={<AdminPanelSettings />}>
                Login as Admin
              </Button>
              <Button variant="text" fullWidth sx={{ mt: 1.5 }} startIcon={<ArrowBack />}
                onClick={() => { setMode('login'); setError(''); }}>
                Back to Student Login
              </Button>
            </>}
          </CardContent>
        </Card>

        {/* ---------- demo accounts autofill panel ---------- */}
        {demo?.enabled && (
          <Card variant="outlined" sx={{ width: '100%', maxWidth: 420, mt: 2, borderRadius: 4 }}>
            <DemoAccountsPanel
              demo={demo} picked={demoPicked}
              visible={mode !== 'signup'}
              adminMode={mode === 'admin'}
              onPick={(u) => {
                setDemoPicked(u.username);
                setLoginForm((f) => ({ ...f, username: u.username, password: demo.password }));
              }}
            />
          </Card>
        )}
      </Box>
    </Box>
  );
}

function DemoAccountsPanel({ demo, picked, visible, adminMode, onPick }) {
  const [open, setOpen] = useState(true);
  if (!visible) return null;
  const users = adminMode
    ? demo.users.filter((u) => u.role !== 'student')
    : demo.users.filter((u) => u.role === 'student');
  return (
    <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ cursor: 'pointer' }}
        onClick={() => setOpen(!open)}>
        <Typography variant="subtitle2" fontWeight={700}>Demo Accounts</Typography>
        <Box sx={{ flexGrow: 1 }} />
        <Chip size="small" label={open ? 'Hide' : 'Show'} variant="outlined" />
      </Stack>
      {open && <>
        <Stack spacing={0.75} mt={1.25}>
          {users.map((u) => (
            <Card key={u.username} variant="outlined" onClick={() => onPick(u)}
              sx={{
                cursor: 'pointer', borderRadius: 2, py: 0,
                borderColor: picked === u.username ? 'primary.main' : 'divider',
                bgcolor: (t) => (picked === u.username
                  ? alpha(t.palette.primary.main, 0.14)
                  : t.palette.background.paper),
                '&:hover': { borderColor: 'primary.light' },
              }}>
              <CardContent sx={{ py: 1, '&:last-child': { pb: 1 }, display: 'flex',
                alignItems: 'center', gap: 1.5 }}>
                <Avatar sx={{ width: 32, height: 32, fontSize: 13, fontWeight: 700,
                  bgcolor: (t) => (picked === u.username
                    ? t.palette.primary.main
                    : alpha(t.palette.primary.main, 0.16)),
                  color: (t) => (picked === u.username ? '#fff' : t.palette.primary.main) }}>
                  {u.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}
                </Avatar>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" fontWeight={700} noWrap>{u.name}</Typography>
                  <Typography variant="caption" color="text.secondary" noWrap
                    sx={{ display: 'block' }}>{u.note}</Typography>
                </Box>
                <Box sx={{ flexGrow: 1 }} />
                <Chip size="small" label={u.role === 'owner' ? 'Admin' : u.role === 'crew' ? 'Crew' : 'Student'}
                  color={u.role === 'student' ? 'default' : 'primary'} variant="outlined" />
              </CardContent>
            </Card>
          ))}
        </Stack>
        <Typography variant="caption" color="text.secondary" mt={1.25} display="block">
          Click a sample to autofill. Password for all demo accounts: <b>{demo.password}</b>.
          Demo accounts for testing only.
        </Typography>
      </>}
    </CardContent>
  );
}

function PreviewRow({ label, cells }) {
  return (
    <Box component="tr">
      <Box component="td" sx={{ pr: 1, verticalAlign: 'middle' }}>
        <Typography variant="caption" color="text.secondary" fontWeight={700}
          sx={{ whiteSpace: 'nowrap', fontSize: { xs: 9.5, sm: 11 } }}>{label}</Typography>
      </Box>
      {cells.map((m) => (
        <Box component="td" key={m.code} sx={{ py: 0.4, px: 0.5, verticalAlign: 'middle' }}>
          <PreviewSlot m={m} />
        </Box>
      ))}
    </Box>
  );
}

function PreviewSlot({ m }) {
  const dot = STATUS_DOTS[m.status] || STATUS_DOTS.unknown;
  const short = m.status === 'in_use' ? 'in use' :
    m.status === 'out_of_order' ? 'out of order' :
    m.status === 'reserved' ? 'reserved' :
    m.status === 'finished' ? 'finished' :
    m.status === 'unknown' ? 'unknown' : 'available';
  return (
    <Box aria-label={`${m.code}, ${short}`} sx={{
      border: '1px solid', borderColor: 'divider', borderRadius: 1.5,
      px: { xs: 0.5, sm: 1 }, py: 0.6, textAlign: 'center',
      width: { xs: 48, sm: 62 }, maxWidth: { xs: 48, sm: 62 },
    }}>
      <Typography fontWeight={800} fontSize={13} lineHeight={1.2}>{m.code}</Typography>
      <Stack direction="row" spacing={0.6} alignItems="center" justifyContent="center"
        sx={{ minWidth: 0 }}>
        <Box aria-hidden="true" sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: dot.color, flexShrink: 0 }} />
        <Typography variant="caption" color="text.secondary" noWrap
          sx={{ fontSize: 10.5, fontWeight: 600, minWidth: 0 }}>{short}</Typography>
      </Stack>
    </Box>
  );
}

function PreviewStat({ icon, label, value }) {
  return (
    <Card variant="outlined" sx={{ flex: 1, borderRadius: 3 }}>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 }, textAlign: 'center' }}>
        <Stack direction="row" spacing={1} justifyContent="center" alignItems="center" mb={0.5}>
          {icon}
          <Typography variant="caption" fontWeight={700}>{label}</Typography>
        </Stack>
        <Typography fontWeight={800} fontSize={20}>{value}</Typography>
        <Typography variant="caption" color="text.secondary">available</Typography>
      </CardContent>
    </Card>
  );
}

function Feature({ icon, text }) {
  return (
    <Stack direction="row" spacing={0.75} alignItems="center">
      {icon}
      <Typography variant="caption" color="text.secondary" fontWeight={600}
        sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{text}</Typography>
    </Stack>
  );
}
