import { useEffect, useState } from 'react';
import {
  Box, Card, CardContent, Typography, Button, Chip, Stack, Alert, Dialog,
  DialogTitle, DialogContent, DialogActions, TextField, Snackbar, Table,
  TableBody, TableCell, TableContainer, TableHead, TableRow, LinearProgress,
} from '@mui/material';
import { Build, WifiOff, CheckCircle, Engineering } from '@mui/icons-material';
import api from '../api';

const fmtDT = (iso) => iso ? new Date(iso).toLocaleString([], {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}) : '—';

export default function CrewTasks() {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState('');
  const [msgSeverity, setMsgSeverity] = useState('success');
  const [update, setUpdate] = useState(null); // fault being updated
  const [notes, setNotes] = useState('');

  const load = () => api.get('/crew/tasks/').then(({ data }) => setData(data)).catch(() => setData({ tasks: [], resolved: [], offline: [] }));
  useEffect(() => { load(); }, []);

  if (!data) return <LinearProgress sx={{ mt: 4 }} />;

  const restore = async (m) => {
    try {
      await api.post(`/machines/${m.id}/restore/`);
      setMsg(`${m.code} is back online.`);
    } catch (e) {
      setMsg(e?.response?.data?.detail || `Could not restore ${m.code}.`);
      setMsgSeverity('error');
    }
    load();
  };

  const saveUpdate = async () => {
    try {
      await api.post(`/faults/${update.id}/update/`, { status: update.next, notes });
      setMsg(`Task ${update.machine_code} updated.`);
      setMsgSeverity('success');
      setUpdate(null); setNotes('');
      load();
    } catch (e) {
      setMsg(e?.response?.data?.detail || 'Update failed.');
      setMsgSeverity('error');
    }
  };

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 900, mx: 'auto' }}>
      <Stack direction="row" alignItems="center" spacing={1} mb={2.5}>
        <Engineering color="primary" />
        <Typography variant="h5" fontWeight={800}>Fault Tasks</Typography>
        <Box sx={{ flexGrow: 1 }} />
        <Chip label={`${data.tasks.length} open`} color="error" size="small" />
      </Stack>

      {data.offline.length > 0 && (
        <Alert severity="warning" icon={<WifiOff />} sx={{ mb: 2.5 }}>
          <Typography fontWeight={700} fontSize={14} mb={0.5}>
            {data.offline.map((m) => m.code).join(', ')} lost IoT signal
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {data.offline.map((m) => (
              <Button key={m.id} size="small" variant="outlined" onClick={() => restore(m)}>
                Mark {m.code} back online
              </Button>
            ))}
          </Stack>
        </Alert>
      )}

      <Stack spacing={1.5}>
        {data.tasks.map((f) => (
          <Card key={f.id} variant="outlined" sx={{ borderRadius: 3 }}>
            <CardContent sx={{ py: 2, '&:last-child': { pb: 2 } }}>
              <Stack direction="row" alignItems="center" spacing={1.5} flexWrap="wrap" useFlexGap>
                <Chip label={f.machine_code} color="primary" size="small" sx={{ fontWeight: 700 }} />
                <Chip label={f.kind} size="small" variant="outlined" />
                <Chip label={f.status.replace('_', ' ')} size="small"
                  color={f.status === 'open' ? 'error' : 'warning'} />
                <Box sx={{ flexGrow: 1 }} />
                <Stack direction="row" spacing={1}>
                  {f.status === 'open' && (
                    <Button size="small" variant="outlined"
                      onClick={() => setUpdate({ ...f, next: 'in_repair' })}>
                      Start repair
                    </Button>
                  )}
                  <Button size="small" variant="contained" color="success"
                    startIcon={<CheckCircle />}
                    onClick={() => setUpdate({ ...f, next: 'resolved' })}>
                    Mark resolved
                  </Button>
                </Stack>
              </Stack>
              <Typography mt={1.5} fontSize={14}>{f.description}</Typography>
              <Typography variant="caption" color="text.secondary" mt={0.5} display="block">
                Reported by {f.reporter || '—'} · {fmtDT(f.created_at)}
                {f.assignee ? ` · assigned to ${f.assignee}` : ''}
              </Typography>
            </CardContent>
          </Card>
        ))}
        {!data.tasks.length && (
          <Alert severity="success" icon={<CheckCircle />}>
            No open fault tasks. All machines are healthy.
          </Alert>
        )}
      </Stack>

      {data.resolved.length > 0 && (
        <Box mt={4}>
          <Typography fontWeight={700} mb={1.5}>Recently resolved</Typography>
          <TableContainer component={Card} variant="outlined" sx={{ borderRadius: 3 }}>
            <Table size="small">
              <TableHead>
                <TableRow><TableCell>Machine</TableCell><TableCell>Description</TableCell>
                  <TableCell>Resolved</TableCell><TableCell>Notes</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {data.resolved.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell fontWeight={700}>{f.machine_code}</TableCell>
                    <TableCell sx={{ maxWidth: 260 }}>{f.description}</TableCell>
                    <TableCell>{fmtDT(f.resolved_at)}</TableCell>
                    <TableCell sx={{ maxWidth: 260 }}>{f.resolution_notes || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Box>
      )}

      {/* update dialog */}
      <Dialog open={!!update} onClose={() => setUpdate(null)} maxWidth="xs" fullWidth>
        <DialogTitle>
          {update?.next === 'resolved' ? `Resolve ${update?.machine_code}` : `Start repair on ${update?.machine_code}`}
        </DialogTitle>
        <DialogContent sx={{ pt: 2 }}>
          <TextField label="Repair notes" fullWidth multiline rows={3} value={notes}
            onChange={(e) => setNotes(e.target.value)}
            helperText={update?.next === 'resolved'
              ? 'Resolving returns the machine to service; queued students are reassigned automatically.'
              : 'The machine stays out of order while in repair.'} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setUpdate(null)}>Cancel</Button>
          <Button variant="contained" color={update?.next === 'resolved' ? 'success' : 'primary'}
            onClick={saveUpdate}>
            {update?.next === 'resolved' ? 'Mark resolved' : 'Start repair'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!msg} autoHideDuration={6000} onClose={() => setMsg('')}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert onClose={() => setMsg('')} severity={msgSeverity}>{msg}</Alert>
      </Snackbar>
    </Box>
  );
}
