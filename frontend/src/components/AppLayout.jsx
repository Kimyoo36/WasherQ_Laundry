import {
  AppBar, Toolbar, Typography, Box, IconButton, Tooltip, Avatar,
  Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions, Alert,
} from '@mui/material';
import LocalLaundryServiceIcon from '@mui/icons-material/LocalLaundryService';
import FeedbackIcon from '@mui/icons-material/Feedback';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import LogoutIcon from '@mui/icons-material/Logout';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import api from '../api';
import PushToggle from './PushToggle';
import { FeedbackDialog } from './StarRating';

const IDLE_LIMIT_MS = 30 * 60 * 1000;      // auto logout after 30 min
const IDLE_WARN_MS = 28 * 60 * 1000;       // warn at 28 min

const ROLE_LABEL = { student: 'Student', owner: 'Admin', crew: 'Crew' };

export default function AppLayout({ dark, onToggleDark, children }) {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [warnOpen, setWarnOpen] = useState(false);
  const [loggedOutMsg, setLoggedOutMsg] = useState(false);
  const lastActivity = useRef(Date.now());
  const warnTimer = useRef(null);
  const logoutTimer = useRef(null);

  const doLogout = async (reason = 'manual', message = 'You have been logged out.') => {
    // ONE call: this posts the activity record and ends the session server-side.
    // auth.logout() would post /auth/logout/ a second time (403); we just clear
    // the local user instead.
    try {
      await api.post('/auth/logout/', { reason });
    } catch { /* session may already be gone */ }
    setUser(null);
    clearTimeout(warnTimer.current);
    clearTimeout(logoutTimer.current);
    navigate('/login', { replace: true, state: { message } });
  };

  // ---- inactivity auto-logout (28 min warning, 30 min logout) ----
  const resetTimers = () => {
    lastActivity.current = Date.now();
    clearTimeout(warnTimer.current);
    clearTimeout(logoutTimer.current);
    setWarnOpen(false);
    warnTimer.current = setTimeout(() => setWarnOpen(true), IDLE_WARN_MS);
    logoutTimer.current = setTimeout(() => {
      doLogout('auto', 'You were automatically logged out after 30 minutes of inactivity.');
    }, IDLE_LIMIT_MS);
  };

  useEffect(() => {
    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    const throttled = (() => {
      let last = 0;
      return () => {
        if (Date.now() - last > 5000) {
          last = Date.now();
          resetTimers();
        }
      };
    })();
    events.forEach((e) => window.addEventListener(e, throttled, { passive: true }));
    resetTimers();
    return () => {
      events.forEach((e) => window.removeEventListener(e, throttled));
      clearTimeout(warnTimer.current);
      clearTimeout(logoutTimer.current);
    };
  }, []);

  const initials = (user?.first_name || user?.username || '?').slice(0, 1).toUpperCase();

  const NAV = {
    student: [
      ['/student/status', 'Machines'], ['/student/history', 'History'],
      ['/student/vouchers', 'Vouchers'], ['/student/report', 'Report'],
      ['/student/account', 'Account'],
    ],
    owner: [['/admin/dashboard', 'Dashboard']],
    crew: [['/crew/faults', 'Fault Tasks']],
  };
  const navItems = NAV[user?.role] || [];
  const location = useLocation();

  return (
    <Box minHeight="100vh" display="flex" flexDirection="column" onPointerDown={() => {}}>
      <AppBar position="sticky" elevation={0} color="inherit"
        sx={{ borderBottom: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Toolbar sx={{ gap: 1.5 }}>
          <Avatar sx={{ bgcolor: 'primary.main', width: 38, height: 38 }}>
            <LocalLaundryServiceIcon fontSize="small" />
          </Avatar>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="subtitle1" fontWeight={700} noWrap sx={{ lineHeight: 1.2 }}>
              Online Laundry UKM
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap>
              Universiti Kebangsaan Malaysia
            </Typography>
          </Box>

          {/* user identity + always-visible logout */}
          <Chip
            avatar={<Avatar sx={{ bgcolor: 'primary.main', width: 24, height: 24, fontSize: 12, fontWeight: 700 }}>{initials}</Avatar>}
            label={<Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
              {user?.first_name} · {ROLE_LABEL[user?.role] || user?.role}
            </Box>}
            variant="outlined"
            sx={{ maxWidth: 220, '& .MuiChip-label': { overflow: 'hidden' } }}
          />
          <Tooltip title="Log out">
            <Button
              color="error" variant="outlined" size="small"
              onClick={() => setConfirmOpen(true)}
              startIcon={<LogoutIcon />}
              sx={{ flexShrink: 0, fontWeight: 700, borderColor: 'divider' }}
            >
              <Typography variant="button" sx={{ display: { xs: 'none', sm: 'inline' } }}>Logout</Typography>
            </Button>
          </Tooltip>
          {user?.role === 'student' && (
            <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center' }}>
              <PushToggle />
            </Box>
          )}
          {user?.role === 'student' && (
            <Tooltip title="Give feedback">
              <IconButton onClick={() => setFeedbackOpen(true)}
                aria-label="Give feedback" sx={{ flexShrink: 0 }}>
                <FeedbackIcon />
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={dark ? 'Light mode' : 'Dark mode'}>
            <IconButton onClick={onToggleDark} aria-label="toggle dark mode" sx={{ flexShrink: 0 }}>
              {dark ? <LightModeIcon /> : <DarkModeIcon />}
            </IconButton>
          </Tooltip>
        </Toolbar>
        {navItems.length > 1 && (
          <Box sx={{ px: 2, pb: 1, display: { xs: 'none', md: 'flex' }, gap: 0.5,
            borderTop: 1, borderColor: 'divider' }}>
            {navItems.map(([path, label]) => (
              <Button key={path} size="small"
                variant={location.pathname === path ? 'contained' : 'text'}
                onClick={() => navigate(path)}>
                {label}
              </Button>
            ))}
          </Box>
        )}
      </AppBar>

      <Box component="main" sx={{ flexGrow: 1, pb: { xs: 9, md: 6 } }}>
        {children}
      </Box>

      {/* logout confirmation */}
      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Log out?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to log out?
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setConfirmOpen(false)}>Cancel</Button>
          <Button variant="contained" color="error" startIcon={<LogoutIcon />}
            onClick={() => { setConfirmOpen(false); doLogout('manual'); }}>
            Logout
          </Button>
        </DialogActions>
      </Dialog>

      {/* star feedback (students) */}
      {user?.role === 'student' && (
        <FeedbackDialog
          open={feedbackOpen}
          onClose={() => setFeedbackOpen(false)}
          onSubmit={async (payload) => { await api.post('/me/feedback/', payload); }}
        />
      )}

      {/* inactivity warning: 2 minutes left */}
      <Dialog open={warnOpen} maxWidth="xs" fullWidth>
        <DialogTitle>Still there?</DialogTitle>
        <DialogContent>
          <Alert severity="warning">
            You will be logged out in 2 minutes due to inactivity.
          </Alert>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="contained" onClick={resetTimers}>Stay logged in</Button>
          <Button onClick={() => doLogout('auto', 'You have been logged out.')}>Log out now</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
