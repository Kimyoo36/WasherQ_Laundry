import { useEffect, useState } from 'react';
import {
  Box, Card, CardContent, Typography, TextField, Button, MenuItem, Stack, Alert,
  FormControl, InputLabel, Select, Snackbar,
} from '@mui/material';
import { ReportProblem, CameraAlt } from '@mui/icons-material';
import api from '../api';

export default function ReportFaultPage() {
  const [machines, setMachines] = useState([]);
  const [form, setForm] = useState({ machine: '', kind: 'faulty', description: '', photo: '' });
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/board/').then(({ data }) => setMachines(data.machines)).catch(() => {});
  }, []);

  const submit = async () => {
    setBusy(true);
    try {
      await api.post('/faults/report/', {
        machine: Number(form.machine), kind: form.kind,
        description: form.description, photo: form.photo,
      });
      setDone('Report submitted. The maintenance crew has been notified and the machine is blocked from booking.');
      setForm({ machine: '', kind: 'faulty', description: '', photo: '' });
    } catch (e) {
      const d = e?.response?.data || {};
      const msg = typeof d === 'object' && !d.detail
        ? Object.entries(d).map(([k, v]) => `${k.replace('_', ' ')}: ${Array.isArray(v) ? v.join(' ') : v}`).join(' · ')
        : d.detail || 'Could not submit the report.';
      setDone(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box maxWidth={560}>
      <Typography variant="h5" fontWeight={800} mb={0.5}>Report a Problem</Typography>
      <Typography color="text.secondary" mb={2.5}>
        Faulty or dirty machine? Report it and the crew gets a task instantly.
      </Typography>

      <Card variant="outlined" sx={{ borderRadius: 3 }}>
        <CardContent sx={{ p: 3 }}>
          <Stack spacing={2.5}>
            <FormControl fullWidth size="small">
              <InputLabel>Machine</InputLabel>
              <Select value={form.machine} label="Machine"
                onChange={(e) => setForm({ ...form, machine: e.target.value })}>
                {machines.map((m) => (
                  <MenuItem key={m.code} value={m.id}>
                    {m.code} · {m.name} {m.status === 'out_of_order' ? '(already out of order)' : ''}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl fullWidth size="small">
              <InputLabel>Problem type</InputLabel>
              <Select value={form.kind} label="Problem type"
                onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                <MenuItem value="faulty">Faulty (machine not working)</MenuItem>
                <MenuItem value="dirty">Dirty (needs cleaning)</MenuItem>
              </Select>
            </FormControl>
            <TextField label="Describe the problem" multiline rows={4} fullWidth
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              helperText="What happens when you use it? Any error code on the display?" />
            <Button variant="outlined" component="label" startIcon={<CameraAlt />} size="small">
              Attach photo (optional)
              <input type="file" accept="image/*" hidden onChange={(e) =>
                setForm({ ...form, photo: e.target.files?.[0]?.name || '' })} />
            </Button>
            {form.photo && (
              <Typography variant="caption" color="text.secondary">📎 {form.photo}</Typography>
            )}
            <Button variant="contained" size="large" disabled={busy || !form.machine || form.description.trim().length < 5}
              startIcon={<ReportProblem />} onClick={submit}>
              Submit report
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <Snackbar open={!!done} autoHideDuration={8000} onClose={() => setDone('')}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert onClose={() => setDone('')} severity={done.startsWith('Report') ? 'success' : 'error'}
          sx={{ mb: { xs: 7, md: 0 } }}>{done}</Alert>
      </Snackbar>
    </Box>
  );
}
