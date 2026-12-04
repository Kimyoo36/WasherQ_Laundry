import { useEffect, useState } from 'react';
import {
  Card, CardContent, Typography, Box, Button, LinearProgress, Stack, Chip,
} from '@mui/material';
import { ConfirmationNumber } from '@mui/icons-material';
import api from '../api';
import PricingTriangle from '../components/PricingTriangle';

const dt = (iso) => iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export default function VouchersPage() {
  const [vouchers, setVouchers] = useState(null);
  const [usesToNext, setUsesToNext] = useState(10);
  const [msg, setMsg] = useState('');

  const load = () => {
    api.get('/me/vouchers/').then(({ data }) => setVouchers(data)).catch(() => setVouchers([]));
    api.get('/board/').then(({ data }) => setUsesToNext(data.uses_to_next_voucher)).catch(() => {});
  };
  useEffect(() => { load(); }, []);

  if (!vouchers) return null;
  const ready = vouchers.filter((v) => !v.claimed_at && !v.used_at);
  const progress = 10 - usesToNext;

  const claim = async (v) => {
    try {
      await api.post(`/vouchers/${v.id}/claim/`);
      setMsg('Voucher claimed — it will be applied to your next wash.');
    } catch (e) {
      setMsg(e?.response?.data?.detail || 'Could not claim the voucher.');
    }
    load();
  };

  return (
    <Box>
      <Typography variant="h5" fontWeight={800} mb={0.5}>My Vouchers</Typography>
      <Typography color="text.secondary" mb={2.5}>
        One RM1 voucher is issued automatically on every 10th completed use.
      </Typography>

      <Box mb={3} maxWidth={420}>
        <PricingTriangle compact />
      </Box>

      <Card variant="outlined" sx={{ borderRadius: 3, mb: 3, bgcolor: '#FAF0D2', border: 0 }}>
        <CardContent>
          <Stack direction="row" alignItems="center" spacing={2}>
            <ConfirmationNumber sx={{ color: '#9A741A', fontSize: 34 }} />
            <Box sx={{ flexGrow: 1 }}>
              <Typography fontWeight={700} color="#7A5405">
                {progress} of 10 uses to your next RM1 voucher
              </Typography>
              <LinearProgress variant="determinate" value={progress * 10} sx={{ mt: 1,
                bgcolor: 'rgba(154,116,26,.18)', '& .MuiLinearProgress-bar': { bgcolor: '#9A741A' } }} />
            </Box>
          </Stack>
        </CardContent>
      </Card>

      {msg && <Chip label={msg} sx={{ mb: 2 }} color="success" />}

      <Stack spacing={1.5}>
        {vouchers.map((v) => {
          const state = v.used_at ? 'used' : v.claimed_at ? 'claimed' : 'ready';
          return (
            <Card key={v.id} variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2, '&:last-child': { pb: 2 } }}>
                <Box sx={{ width: 52, height: 34, borderRadius: 1.5, bgcolor: '#FAF0D2',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#7A5405', fontWeight: 800, border: '1px dashed #9A741A' }}>
                  RM1
                </Box>
                <Box sx={{ flexGrow: 1 }}>
                  <Typography fontWeight={700} fontSize={14}>Voucher {v.code}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    issued {dt(v.issued_at)}{v.used_at ? ` · used ${dt(v.used_at)}` : v.claimed_at ? ` · claimed ${dt(v.claimed_at)}` : ''}
                  </Typography>
                </Box>
                {state === 'ready' && (
                  <Button variant="contained" size="small" onClick={() => claim(v)}>Claim</Button>
                )}
                {state === 'claimed' && <Chip label="Claimed" color="primary" size="small" />}
                {state === 'used' && <Chip label="Used" variant="outlined" size="small" />}
              </CardContent>
            </Card>
          );
        })}
        {!vouchers.length && (
          <Typography color="text.secondary" variant="body2">
            No vouchers yet — keep washing, your first RM1 voucher arrives at 10 uses.
          </Typography>
        )}
      </Stack>
    </Box>
  );
}
