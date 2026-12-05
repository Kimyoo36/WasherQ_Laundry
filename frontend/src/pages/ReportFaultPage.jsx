import { useEffect, useRef, useState } from 'react';
import {
  Box, Card, CardContent, Typography, TextField, Button, MenuItem, Stack, Alert,
  FormControl, InputLabel, Select, Snackbar, Chip, Tooltip,
} from '@mui/material';
import { ReportProblem, CameraAlt, Delete, PhotoCamera } from '@mui/icons-material';
import api from '../api';
import FaultPhotoThumb from '../components/FaultPhotoThumb';

const PROBLEM_TYPES = [
  ['mechanical', "Mechanical / Won't start (broken door, spin, power)", true],
  ['leak', 'Water leak / Soap overflow (drain leak, suds spilling)', true],
  ['not_heating', 'Not heating / Not drying properly (dryer heat issue)', true],
  ['payment_error', 'Payment / Start error (paid but machine did not start)', false],
  ['unattended', 'Unattended clothes / Leftover items inside drum', false],
];

const STATUS_CHIP = {
  open: { label: 'Open', color: 'error' },
  in_repair: { label: 'In repair', color: 'warning' },
  resolved: { label: 'Resolved', color: 'success' },
};

const dt = (iso) => iso ? new Date(iso).toLocaleString([], {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}) : '—';

export default function ReportFaultPage() {
  const [machines, setMachines] = useState([]);
  const [myFaults, setMyFaults] = useState([]);
  const [form, setForm] = useState({ machine: '', kind: 'mechanical', description: '' });
  const [photoFile, setPhotoFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [done, setDone] = useState('');
  const [doneSeverity, setDoneSeverity] = useState('success');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef(null);

  const load = () => {
    api.get('/board/').then(({ data }) => setMachines(data.machines)).catch(() => {});
    api.get('/faults/report/').then(({ data }) => setMyFaults(data)).catch(() => {});
  };
  useEffect(() => { load(); }, []);

  // revoke the object URL whenever the preview changes or unmounts
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const pickPhoto = (file) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (file) {
      setPhotoFile(file);
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPhotoFile(null);
      setPreviewUrl('');
    }
  };

  const removePhoto = () => {
    if (fileInput.current) fileInput.current.value = '';
    pickPhoto(null);
  };

  const submit = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('machine', form.machine);
      fd.append('kind', form.kind);
      fd.append('description', form.description);
      if (photoFile) fd.append('photo_file', photoFile);
      await api.post('/faults/report/', fd);
      const blocking = PROBLEM_TYPES.find((p) => p[0] === form.kind)?.[1];
      setDoneSeverity('success');
      setDone(blocking
        ? 'Report submitted. The maintenance crew has been notified and the machine is blocked from booking.'
        : 'Report submitted. Staff have been notified — the machine stays bookable.');
      setForm({ machine: '', kind: 'mechanical', description: '' });
      removePhoto();
      load(); // refresh My Reported Faults
    } catch (e) {
      const d = e?.response?.data || {};
      const msg = typeof d === 'object' && !d.detail
        ? Object.entries(d).map(([k, v]) => `${k.replace('_', ' ')}: ${Array.isArray(v) ? v.join(' ') : v}`).join(' · ')
        : d.detail || 'Could not submit the report.';
      setDoneSeverity('error');
      setDone(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box maxWidth={640}>
      <Typography variant="h5" fontWeight={800} mb={0.5}>Report a Problem</Typography>
      <Typography color="text.secondary" mb={2.5}>
        Faulty or dirty machine? Report it and the crew gets a task instantly.
      </Typography>

      <Card variant="outlined" sx={{ borderRadius: 3, mb: 3 }}>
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
                {PROBLEM_TYPES.map(([v, label]) => (
                  <MenuItem key={v} value={v}>{label}</MenuItem>
                ))}
              </Select>
              <Typography variant="caption" sx={{ mt: 0.5, display: 'block' }}
                color={PROBLEM_TYPES.find((p) => p[0] === form.kind)?.[1] ? 'error' : 'text.secondary'}>
                {PROBLEM_TYPES.find((p) => p[0] === form.kind)?.[1]
                  ? 'This type marks the machine Out of Order so it cannot be booked.'
                  : 'This type notifies staff without blocking booking.'}
              </Typography>
            </FormControl>
            <TextField label="Describe the problem" multiline rows={4} fullWidth
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              helperText="What happens when you use it? Any error code on the display?" />

            {/* photo picker with instant preview */}
            <Box>
              <Button variant="outlined" component="label" startIcon={<PhotoCamera />}>
                Attach photo (optional)
                <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp"
                  hidden onChange={(e) => pickPhoto(e.target.files?.[0] || null)} />
              </Button>
              {photoFile && previewUrl && (
                <Stack direction="row" spacing={1.5} alignItems="center" mt={1.5}>
                  <Box component="img" src={previewUrl} alt="Selected fault photo"
                    sx={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 2,
                      border: 1, borderColor: 'divider' }} />
                  <Typography variant="caption" color="text.secondary" noWrap
                    sx={{ maxWidth: 220 }}>{photoFile.name}</Typography>
                  <Tooltip title="Remove photo">
                    <IconButton size="small" color="error" onClick={removePhoto}
                      aria-label="Remove photo"><Delete fontSize="small" /></IconButton>
                  </Tooltip>
                </Stack>
              )}
              <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
                JPEG, PNG or WebP, up to 5 MB.
              </Typography>
            </Box>

            <Button variant="contained" size="large" startIcon={<ReportProblem />}
              disabled={busy || !form.machine || form.description.trim().length < 5}
              onClick={submit}>
              Submit report
            </Button>
          </Stack>
        </CardContent>
      </Card>

      {/* my reported faults */}
      <Typography variant="h6" fontWeight={800} mb={1.5}>My Reported Faults</Typography>
      <Stack spacing={1.5}>
        {myFaults.map((f) => {
          const chip = STATUS_CHIP[f.status] || STATUS_CHIP.open;
          return (
            <Card key={f.id} variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent sx={{ py: 1.75, '&:last-child': { pb: 1.75 },
                display: 'flex', gap: 2, alignItems: 'flex-start' }}>
                {f.photo ? <FaultPhotoThumb src={f.photo} alt={`Fault photo for ${f.machine_code}`} />
                  : <Box sx={{ width: 56, height: 56, borderRadius: 2, bgcolor: 'action.hover',
                      display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <CameraAlt color="disabled" fontSize="small" />
                    </Box>}
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Stack direction="row" spacing={1} alignItems="center" mb={0.5} useFlexGap flexWrap="wrap">
                    <Chip label={f.machine_code} size="small" color="primary" sx={{ fontWeight: 700 }} />
                    <Chip label={f.kind_label || f.kind} size="small" variant="outlined" />
                    <Chip label={chip.label} size="small" color={chip.color} variant="outlined" />
                    <Box sx={{ flexGrow: 1 }} />
                    <Typography variant="caption" color="text.secondary">{dt(f.created_at)}</Typography>
                  </Stack>
                  <Typography fontSize={13.5}>{f.description}</Typography>
                </Box>
              </CardContent>
            </Card>
          );
        })}
        {!myFaults.length && (
          <Typography color="text.secondary" variant="body2">
            You have not reported any problems yet. Reports you submit appear here with their photos.
          </Typography>
        )}
      </Stack>

      <Snackbar open={!!done} autoHideDuration={8000} onClose={() => setDone('')}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert onClose={() => setDone('')} severity={doneSeverity}
          sx={{ mb: { xs: 7, md: 0 } }}>{done}</Alert>
      </Snackbar>
    </Box>
  );
}
