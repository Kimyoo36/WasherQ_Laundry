import { useEffect, useState } from 'react';
import {
  Card, CardContent, Typography, Stack, Chip, Button, Dialog, DialogTitle,
  DialogContent, DialogActions, Box, List, ListItem, ListItemIcon, ListItemText,
  Divider,
} from '@mui/material';
import {
  AccountBalanceWallet, AddCard, TrendingUp, TrendingDown, Replay,
} from '@mui/icons-material';
import api from '../api';

const rm = (v) => `RM ${Math.abs(Number(v)).toFixed(2)}`;

/* Campus Wallet: balance chip, top-up dialog (RM10/20/50), transaction ledger. */
export default function WalletPanel() {
  const [data, setData] = useState(null);
  const [topupOpen, setTopupOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const [topupErr, setTopupErr] = useState('');
  const load = () => api.get('/me/wallet/')
    .then(({ data }) => { setData(data); setErr(false); })
    .catch(() => setErr(true));
  useEffect(() => { load(); }, []);

  if (!data && !err) {
    return (
      <Card variant="outlined" sx={{ borderRadius: 3 }}>
        <CardContent sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
          <AccountBalanceWallet color="primary" />
          <Typography variant="body2" color="text.secondary">Loading wallet…</Typography>
        </CardContent>
      </Card>
    );
  }
  if (err) {
    return (
      <Card variant="outlined" sx={{ borderRadius: 3 }}>
        <CardContent>
          <Alert severity="error" action={
            <Button size="small" onClick={load}>Retry</Button>
          }>
            Could not load your Campus Wallet.
          </Alert>
        </CardContent>
      </Card>
    );
  }

  const topup = async (amount) => {
    setBusy(true); setTopupErr('');
    try {
      await api.post('/me/wallet/topup/', { amount });
      setTopupOpen(false);
      await load();
    } catch (e) {
      setTopupErr(e?.response?.data?.detail || 'Top-up failed.');
    } finally {
      setBusy(false);
    }
  };

  const kindIcon = (k) => k === 'topup' ? <TrendingUp fontSize="small" color="success" /> :
    k === 'refund' ? <Replay fontSize="small" color="info" /> :
    <TrendingDown fontSize="small" color="error" />;

  return (
    <Card variant="outlined" sx={{ borderRadius: 3 }} component="section" aria-label="Campus wallet">
      <CardContent>
        <Stack direction="row" alignItems="center" spacing={1} mb={1.5}>
          <AccountBalanceWallet color="primary" fontSize="small" />
          <Typography fontWeight={700} fontSize={15}>Campus Wallet</Typography>
          <Box sx={{ flexGrow: 1 }} />
          <Chip color="primary" label={rm(data.balance)}
            sx={{ fontWeight: 800, fontSize: 14 }} />
          <Button size="small" variant="outlined" startIcon={<AddCard />}
            onClick={() => setTopupOpen(true)}>Top up</Button>
        </Stack>

        <List dense disablePadding>
          {data.transactions.length === 0 && (
            <Typography variant="body2" color="text.secondary" py={1}>
              No transactions yet. Top up to pay washes with one tap — and get
              automatic refunds if a machine breaks down mid-cycle.
            </Typography>
          )}
          {data.transactions.slice(0, 6).map((t) => (
            <ListItem key={t.id} disableGutters sx={{ py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}>
              <ListItemIcon sx={{ minWidth: 32 }}>{kindIcon(t.kind)}</ListItemIcon>
              <ListItemText
                primary={t.notes || t.kind}
                secondary={new Date(t.created_at).toLocaleString([], {
                  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                primaryTypographyProps={{ fontWeight: 600, fontSize: 13.5 }}
                secondaryTypographyProps={{ fontSize: 11.5 }}
              />
              <Box sx={{ textAlign: 'right' }}>
                <Typography fontWeight={800} fontSize={13.5}
                  color={Number(t.amount_rm) >= 0 ? 'success.main' : 'text.primary'}>
                  {Number(t.amount_rm) >= 0 ? '+' : '−'} {rm(t.amount_rm)}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block">
                  Bal: {rm(t.balance_after)}
                </Typography>
              </Box>
            </ListItem>
          ))}
        </List>

        <Typography variant="caption" color="text.secondary" mt={1} display="block">
          Balance shown after each transaction.
        </Typography>
      </CardContent>

      <Dialog open={topupOpen} onClose={() => setTopupOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Top up Campus Wallet</DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          {topupErr && <Typography color="error" variant="body2" mb={1}>{topupErr}</Typography>}
          <Stack direction="row" spacing={1.5} justifyContent="center">
            {[10, 20, 50].map((a) => (
              <Button key={a} variant="outlined" size="large" disabled={busy}
                onClick={() => topup(a)} sx={{ flexDirection: 'column', minWidth: 88 }}>
                <Typography fontWeight={800}>RM {a}</Typography>
              </Button>
            ))}
          </Stack>
          <Divider sx={{ my: 2 }} />
          <Typography variant="caption" color="text.secondary">
            Simulated top-up in this demo. On the live system this opens the FPX/e-wallet
            gateway.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setTopupOpen(false)}>Cancel</Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
