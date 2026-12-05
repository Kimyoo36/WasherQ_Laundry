import { useEffect, useState } from 'react';
import {
  Box, Card, CardContent, Typography, Stack, Chip, Divider, Avatar,
} from '@mui/material';
import {
  AccountCircle, ReceiptLong, Autorenew, CheckCircle, Timer,
} from '@mui/icons-material';
import api from '../api';
import WalletPanel from '../components/WalletPanel';
import PushToggle from '../components/PushToggle';
import { useAuth } from '../auth';

const dt = (iso) => iso ? new Date(iso).toLocaleString([], {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}) : '—';

/* Track Transactions: active + past uses with status indicators */
function TransactionRow({ code, title, sub, color, icon, right }) {
  return (
    <Stack direction="row" alignItems="center" spacing={1.5} py={1.25}
      sx={{ '& + &': { borderTop: 1, borderColor: 'divider' } }}>
      <Avatar sx={{
        width: 34, height: 34, bgcolor: `${color}1A`, color,
      }}>
        {icon}
      </Avatar>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography fontWeight={700} fontSize={14} noWrap>{title}</Typography>
        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
          {sub}
        </Typography>
      </Box>
      {right}
    </Stack>
  );
}

export default function AccountActivity() {
  const { user } = useAuth();
  const [usage, setUsage] = useState(null);
  const [machines, setMachines] = useState({});

  useEffect(() => {
    api.get('/me/usage/').then(({ data }) => setUsage(data)).catch(() => setUsage([]));
    api.get('/board/').then(({ data }) => {
      const map = {};
      data.machines.forEach((m) => { map[m.id] = m; });
      setMachines(map);
    }).catch(() => {});
  }, []);

  if (!usage) return null;

  const active = usage.filter((u) => !u.ended_at);
  const past = usage.filter((u) => u.ended_at).slice(0, 8);

  return (
    <Box>
      <Typography variant="h5" fontWeight={800} mb={0.5}>Account &amp; Activity</Typography>
      <Typography color="text.secondary" mb={2.5}>
        Your transactions and profile.
      </Typography>

      <Box mb={2.5}>
        <WalletPanel />
      </Box>

      <Box mb={2.5}>
        <Card variant="outlined" sx={{ borderRadius: 3 }}>
          <CardContent sx={{ py: 1.75, '&:last-child': { pb: 1.75 },
            display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            <PushToggle />
            <Typography variant="caption" color="text.secondary">
              Get cycle-end and your-turn alerts on this device.
            </Typography>
          </CardContent>
        </Card>
      </Box>

      {/* Track Transactions */}
      <Card variant="outlined" sx={{ borderRadius: 3, mb: 2.5 }}>
        <CardContent>
          <Stack direction="row" alignItems="center" spacing={1} mb={1}>
            <ReceiptLong color="primary" fontSize="small" />
            <Typography fontWeight={700} fontSize={15}>Track Transactions</Typography>
            <Box sx={{ flexGrow: 1 }} />
            <Chip size="small" variant="outlined" label={`${active.length} active`} />
          </Stack>
          <Divider sx={{ mb: 0.5 }} />

          {active.map((u) => {
            const live = machines[u.machine] || null;
            const verb = live && live.machine_type === 'dryer' ? 'Dry' : 'Wash';
            const left = live && live.cycle_ends_at
              ? `${Math.max(0, Math.ceil((new Date(live.cycle_ends_at) - Date.now()) / 60000))}m left`
              : 'running';
            return (
              <TransactionRow key={u.id} code={u.machine_code}
                title={`${u.machine_code || (live ? live.code : '—')} — ${verb} (In Progress)`}
                sub={`Started ${dt(u.started_at)} · RM${Number(u.fee_rm).toFixed(2)}`}
                color="#6A1B9A" icon={<Autorenew fontSize="small" />}
                right={<Chip size="small" label={left} color="secondary" variant="outlined" />} />
            );
          })}

          {past.map((u) => (
            <TransactionRow key={u.id} code={u.machine_code}
              title={`${u.machine_code || '—'} — ${u.machine_code && u.machine_code.startsWith('D') ? 'Dryer' : 'Washer'} — (Completed)`}
              sub={`${dt(u.started_at)} → ${dt(u.ended_at)} · collected ${u.collected_at ? dt(u.collected_at) : 'pending'}`}
              color="#2E7D32" icon={<CheckCircle fontSize="small" />}
              right={<Chip size="small" label={`RM${Number(u.fee_rm).toFixed(2)}`} variant="outlined" />} />
          ))}

          {!usage.length && (
            <Typography color="text.secondary" variant="body2" py={2}>
              No transactions yet — book your first wash from the Machines tab.
            </Typography>
          )}
        </CardContent>
      </Card>

      {/* User Profile */}
      <Card variant="outlined" sx={{ borderRadius: 3 }}>
        <CardContent>
          <Stack direction="row" alignItems="center" spacing={1} mb={1}>
            <AccountCircle color="primary" fontSize="small" />
            <Typography fontWeight={700} fontSize={15}>User Profile</Typography>
          </Stack>
          <Divider sx={{ mb: 1.5 }} />
          <Stack spacing={1.25}>
            {[
              ['Full Name', `${user?.first_name || ''} ${user?.last_name || ''}`.trim() || user?.username],
              ['Student Role', 'Student'],
              ['Matric ID', user?.matric_number || '—'],
              ['Email', user?.email || user?.username],
            ].map(([k, v]) => (
              <Stack key={k} direction="row" spacing={2} alignItems="baseline">
                <Typography variant="body2" color="text.secondary" sx={{ width: 130, flexShrink: 0 }}>
                  {k}:
                </Typography>
                <Typography variant="body2" fontWeight={600} noWrap>{v}</Typography>
              </Stack>
            ))}
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
