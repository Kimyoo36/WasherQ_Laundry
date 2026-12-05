import { useEffect, useState } from 'react';
import {
  Card, CardContent, Typography, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Chip, Box, Alert, Stack, Button, Snackbar,
} from '@mui/material';
import api from '../api';
import PricingTriangle from '../components/PricingTriangle';

const rm = (v) => `RM${Number(v).toFixed(2)}`;

function dt(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function HistoryPage() {
  const [rows, setRows] = useState(null);
  const [penalties, setPenalties] = useState(null);
  const [payError, setPayError] = useState('');
  const [payMethod, setPayMethod] = useState('wallet');

  useEffect(() => {
    api.get('/me/usage/').then(({ data }) => setRows(data)).catch(() => setRows([]));
    api.get('/board/').then(({ data }) => setPenalties(data.my_penalties)).catch(() => setPenalties([]));
  }, []);

  const payPenalty = async (p) => {
    setPayError('');
    try {
      await api.post(`/penalties/${p.id}/pay/`, { method: payMethod });
      setPenalties(penalties.filter((x) => x.id !== p.id));
    } catch (e) {
      setPayError(e?.response?.data?.detail || 'Payment failed. Try another method.');
    }
  };

  if (!rows || !penalties) return null;
  const total = rows.reduce((a, r) => a + Number(r.fee_rm), 0);
  const late = rows.filter((r) => r.collected_at && r.ended_at &&
    new Date(r.collected_at) - new Date(r.ended_at) > 20 * 60000).length;

  return (
    <Box>
      <Typography variant="h5" fontWeight={800} mb={0.5}>My History</Typography>
      <Typography color="text.secondary" mb={2.5}>
        {rows.length} uses · {rm(total)} paid · {late} late collections
      </Typography>

      {penalties.filter((p) => !p.paid).map((p) => (
        <Alert key={p.id} severity="error" sx={{ mb: 2 }}
          action={
            <Button color="error" size="small" variant="contained"
              onClick={() => payPenalty(p)}>
              Pay Now
            </Button>
          }>
          Unpaid RM1 penalty ({p.machine_code}, {dt(p.charged_at)}) — pay to keep your account clear.
          <Box component="span" sx={{ display: 'block', fontSize: 12 }}>
            Pay with:
            <Box component="select" value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              sx={{ ml: 0.5, border: 1, borderColor: 'divider', borderRadius: 1, p: 0.25 }}>
              <option value="wallet">Campus Wallet</option>
              <option value="fpx">FPX</option>
            </Box>
          </Box>
        </Alert>
      ))}

      <Box mb={2} maxWidth={420}>
        <PricingTriangle compact />
      </Box>

      <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3, mb: 2 }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Machine</TableCell>
              <TableCell>Start</TableCell>
              <TableCell>End</TableCell>
              <TableCell>Collected</TableCell>
              <TableCell align="right">Fee</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.slice(0, 30).map((r) => (
              <TableRow key={r.id}>
                <TableCell sx={{ fontWeight: 700 }}>{r.machine_code || '—'}</TableCell>
                <TableCell>{dt(r.started_at)}</TableCell>
                <TableCell>{dt(r.ended_at)}</TableCell>
                <TableCell>
                  {r.collected_at ? dt(r.collected_at) : <Chip label="pending" size="small" color="warning" />}
                </TableCell>
                <TableCell align="right">
                  {rm(r.fee_rm)}{r.voucher_applied ? ' ¹' : ''}
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow><TableCell colSpan={5} align="center" color="text.secondary">
                No usage yet — book your first wash!
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {rows.some((r) => r.voucher_applied) && (
        <Typography variant="caption" color="text.secondary">¹ RM1 voucher applied</Typography>
      )}
      <Snackbar open={!!payError} autoHideDuration={5000} onClose={() => setPayError('')}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="error" variant="filled" onClose={() => setPayError('')}
          sx={{ mb: { xs: 7, md: 0 } }}>{payError}</Alert>
      </Snackbar>
    </Box>
  );
}