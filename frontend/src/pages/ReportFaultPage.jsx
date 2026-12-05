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

  const prefillReference = (machineType, description) => {
    // pick the first machine of that type not already out of order
    const m = machines.find((x) => x.machine_type === machineType && x.status !== 'out_of_order')
      || machines.find((x) => x.machine_type === machineType);
    setForm((f) => ({ ...f, machine: m ? m.id : f.machine, kind: 'faulty', description }));
  };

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

      {/* common problems — reference photos (click to prefill) */}
      <Card variant="outlined" sx={{ borderRadius: 3, mb: 2.5 }}>
        <CardContent>
          <Stack direction="row" alignItems="center" spacing={1} mb={1.5}>
            <ReportProblem color="primary" fontSize="small" />
            <Typography fontWeight={700} fontSize={15}>Common problems</Typography>
            <Box sx={{ flexGrow: 1 }} />
            <Typography variant="caption" color="text.secondary">
              Tap a photo to prefill the report
            </Typography>
          </Stack>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: '1fr 1fr' }, gap: 2 }}>
            <FaultReference
              image="/faults/dryer-door-fault.png"
              alt="Dryer with an open, unusable door"
              title="Dryer door not usable"
              caption="The dryer door cannot close or latch, so the machine can't run."
              onClick={() => prefillReference('dryer',
                'Dryer door is not usable — it cannot close/latch properly, so the cycle cannot start. Please inspect the door latch and hinge.')}
            />
            <FaultReference
              image="/faults/washer-soap-overflow.png"
              alt="Washing machine overflowing with soap suds"
              title="Soap overflowing mid-wash"
              caption="Suds pour out of the washer while the cycle is running."
              onClick={() => prefillReference('washer',
                'Soap/foam is coming out of the washing machine while it is running — suds overflow from the door and spill onto the floor. Please check the detergent drawer and drain.')}
            />
          </Box>
        </CardContent>
      </Card>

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

function FaultReference({ image, alt, title, caption, onClick }) {
  return (
    <Card variant="outlined" onClick={onClick} sx={{
      cursor: 'pointer', borderRadius: 2.5, overflow: 'hidden',
      '&:hover': { borderColor: 'primary.main', boxShadow: (t) => t.shadows[2] },
    }}>
      <Box component="img" src={image} alt={alt}
        sx={{ width: '100%', height: 150, objectFit: 'cover', display: 'block' }} />
      <CardContent sx={{ py: 1.25, '&:last-child': { pb: 1.25 } }}>
        <Typography fontWeight={700} fontSize={13.5}>{title}</Typography>
        <Typography variant="caption" color="text.secondary">{caption}</Typography>
      </CardContent>
    </Card>
  );
}
