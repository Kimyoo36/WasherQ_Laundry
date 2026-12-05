import { Box, Card, CardContent, Typography, Button, Chip, Tooltip } from '@mui/material';
import MachineImage from './MachineImage';
import tokens from '../theme';

/* Status dot + timing row per spec (body stays orange; status is never colour-only).
 * Colours come from the WCAG/colour-blind-verified palette in theme.js
 * (Reserved = purple, In Use = blue — as documented in the README). */
export const STATUS_DOTS = {
  available:    { color: tokens.status.available.solid, label: 'Available' },
  reserved:     { color: tokens.status.reserved.solid, label: 'Reserved' },
  in_use:       { color: tokens.status.in_use.solid, label: 'In Use' },
  finished:     { color: tokens.status.finished.solid, label: 'Finished' },
  out_of_order: { color: tokens.status.out_of_order.solid, label: 'Out of Order' },
  unknown:      { color: tokens.status.unknown.solid, label: 'Status unknown' },
};

function fmt(ms) {
  if (ms <= 0) return '0:00';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* Short visible card text (fits 2-per-row 360px cards). The full
   descriptive sentence stays in ariaLabel() and the Tooltip. */
export function statusText(m, nowMs) {
  switch (m.status) {
    case 'available':
      return 'Available';
    case 'reserved':
      return `Hold ${fmt(new Date(m.hold_expires_at) - nowMs)}`;
    case 'in_use':
      return `${fmt(new Date(m.cycle_ends_at) - nowMs)} left`;
    case 'finished':
      return new Date(m.collect_deadline) - nowMs > 0
        ? `Collect ${fmt(new Date(m.collect_deadline) - nowMs)}` : 'Overdue';
    case 'out_of_order':
      return 'Out of Order';
    default:
      return 'Offline';
  }
}

export function ariaLabel(m, nowMs) {
  const type = m.machine_type === 'washer' ? 'Washer' : 'Dryer';
  const num = m.code ? m.code.replace(/^[WD]/, '') : '';
  const dot = STATUS_DOTS[m.status]?.label || m.status;
  const ms = m.status === 'finished'
    ? new Date(m.collect_deadline) - nowMs
    : m.status === 'reserved' ? new Date(m.hold_expires_at) - nowMs
    : m.status === 'in_use' ? new Date(m.cycle_ends_at) - nowMs : 0;
  const full = {
    available: 'Available to book',
    reserved: `Reserved — hold ends in ${fmt(ms)}`,
    in_use: `In use — ${fmt(ms)} left`,
    finished: ms > 0 ? `Finished — collect within ${fmt(ms)}` : 'Finished — overdue',
    out_of_order: 'Out of order',
    unknown: 'Status unknown',
  }[m.status] || statusText(m, nowMs);
  return `${type} ${num}, ${dot}, ${full}`;
}

export default function MachineCard({
  m, nowMs, isMine = false, queueWaiting = 0, allBusy = false,
  onBook, onPay, onCollect, onJoinQueue, onMarkOOO, readOnly = false, justChanged = false,
}) {
  const dot = STATUS_DOTS[m.status] || STATUS_DOTS.unknown;
  const text = statusText(m, nowMs);
  const label = ariaLabel(m, nowMs);

  const action = (() => {
    if (readOnly) return null;
    if (m.status === 'available' && onBook) {
      return <Button fullWidth size="small" variant="contained" onClick={() => onBook(m)}>Book</Button>;
    }
    if (m.status === 'reserved' && isMine && onPay) {
      return <Button fullWidth size="small" variant="contained" onClick={() => onPay(m)}>Pay & Start</Button>;
    }
    if (m.status === 'in_use' && !isMine && allBusy && onJoinQueue) {
      return (
        <Button fullWidth size="small" variant="outlined" onClick={() => onJoinQueue(m)}>
          Join Queue{queueWaiting ? ` (${queueWaiting} waiting)` : ''}
        </Button>
      );
    }
    if (m.status === 'finished' && isMine && onCollect) {
      return <Button fullWidth size="small" variant="contained" color="warning" onClick={() => onCollect(m)}>Collect now</Button>;
    }
    if (m.status === 'out_of_order' && onMarkOOO) {
      return <Button fullWidth size="small" disabled>Unavailable</Button>;
    }
    if (m.status === 'unknown') {
      return <Button fullWidth size="small" disabled>Unavailable</Button>;
    }
    return null;
  })();

  const price = `RM${Number(m.fee_rm).toFixed(Number(m.fee_rm) % 1 ? 2 : 0)}`;

  return (
    <Card sx={{
      height: '100%', display: 'flex', flexDirection: 'column', borderRadius: 3,
      border: m.status === 'unknown' ? '1px dashed' : 1,
      borderColor: m.status === 'unknown' ? 'text.disabled' : 'divider',
      transition: 'box-shadow .3s, transform .15s',
      '&:hover': { transform: 'translateY(-2px)' },
      ...(justChanged ? {
        animation: 'ukm-card-flash 1.2s ease',
        '@keyframes ukm-card-flash': {
          '0%': { boxShadow: (t) => `0 0 0 3px ${t.palette.primary.light}` },
          '100%': { boxShadow: 'none' },
        },
      } : {}),
    }}>
      <CardContent sx={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        pt: 1.75, px: 1.5, pb: 0.5, flexGrow: 1, gap: 0.5,
        // uniform content height regardless of chips
        minHeight: { sm: 148 },
      }}>
        <MachineImage type={m.machine_type} status={m.status} size={96} />
        <Typography fontWeight={800} fontSize={15} mt={0.5}>{m.code}</Typography>
        <Tooltip title={label}>
          <Box
            role="status" aria-label={label}
            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: '100%', minWidth: 0, minHeight: 22, gap: 0.9 }}>
            <Box aria-hidden="true" sx={{
              width: 12, height: 12, borderRadius: '50%', flexShrink: 0,
              bgcolor: dot.color,
              boxShadow: '0 0 0 2px rgba(0,0,0,0.06)',
            }} />
            <Typography variant="body2" color="text.secondary" fontWeight={600}
              sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
                whiteSpace: 'nowrap' }}>
              {text}
            </Typography>
          </Box>
        </Tooltip>
        <Typography fontWeight={800} fontSize={14} mt="auto" mb={0.5}
          sx={{ color: (t) => (t.palette.mode === 'dark'
            ? tokens.primary[300] : t.palette.primary.main) }}>
          {price}
        </Typography>
      </CardContent>
      {/* action slot: same height on every card, even disabled/blank */}
      <Box sx={{ p: 1.25, pt: 0, minHeight: 52, display: 'flex', alignItems: 'flex-start' }}>
        {action || (readOnly ? null : (
          <Button fullWidth size="small" disabled variant="contained">Unavailable</Button>
        ))}
      </Box>
      {m.status !== 'out_of_order' && onMarkOOO && (
        <Box sx={{ p: 1.25, pt: 0 }}>
          <Button fullWidth size="small" variant="outlined" color="error"
            onClick={() => onMarkOOO(m)}>Mark Out of Order</Button>
        </Box>
      )}
    </Card>
  );
}

export function StatusLegend() {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.2, alignItems: 'center', mb: 1.5 }}>
      {Object.entries(STATUS_DOTS).map(([key, v]) => (
        <Box key={key} sx={{ display: 'flex', alignItems: 'center', gap: 0.7 }}>
          <Box aria-hidden="true" sx={{ width: 11, height: 11, borderRadius: '50%', bgcolor: v.color }} />
          <Typography variant="caption" color="text.secondary" fontWeight={600}>{v.label}</Typography>
        </Box>
      ))}
    </Box>
  );
}
