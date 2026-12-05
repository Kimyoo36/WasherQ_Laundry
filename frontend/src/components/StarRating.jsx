import { useState } from 'react';
import { Box, Button, Dialog, DialogTitle, DialogContent, DialogActions,
  Typography, IconButton } from '@mui/material';
import { Star, StarBorder, Feedback as FeedbackIcon } from '@mui/icons-material';

/* Clickable 1-5 star rating. Read-only mode for lists. */
export function StarRating({ value, onChange, size = 32, readOnly = false }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value || 0;
  return (
    <Box role={readOnly ? 'img' : 'radiogroup'}
      aria-label={readOnly ? `${value} out of 5 stars` : 'Rate 1 to 5 stars'}
      sx={{ display: 'inline-flex', gap: 0.5 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} role={readOnly ? undefined : 'radio'}
          aria-checked={readOnly ? undefined : (value === i)}
          aria-label={readOnly ? undefined : `${i} star${i > 1 ? 's' : ''}`}>
          <IconButton
            size="small"
            disabled={readOnly}
            onClick={() => onChange && onChange(i)}
            onMouseEnter={() => !readOnly && setHover(i)}
            onMouseLeave={() => !readOnly && setHover(0)}
            sx={{ p: 0.25, '&:hover': { bgcolor: 'transparent' } }}
            aria-hidden="true" tabIndex={-1}>
            {i <= shown
              ? <Star sx={{ fontSize: size, color: '#B37F0A',
                  ...(hover === i && !readOnly ? { transform: 'scale(1.15)' } : {}) }} />
              : <StarBorder sx={{ fontSize: size, color: 'text.secondary' }} />}
          </IconButton>
        </span>
      ))}
    </Box>
  );
}

/* Post-collection feedback pop-up: rate the cycle 1-5 stars + optional comment. */
export function FeedbackDialog({ open, onClose, machineCode, usageId, machineId, onSubmit }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async () => {
    if (!rating) { setErr('Please pick a star rating.'); return; }
    setBusy(true); setErr('');
    try {
      await onSubmit({ rating, comment, usage: usageId, machine: machineId });
      setRating(0); setComment('');
      onClose();
    } catch (e) {
      setErr(e?.response?.data?.detail || 'Could not submit feedback.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ bgcolor: 'primary.main', color: '#fff', display: 'flex',
        alignItems: 'center', gap: 1 }}>
        <FeedbackIcon /> How was your laundry{machineCode ? ` on ${machineCode}` : ''}?
      </DialogTitle>
      <DialogContent sx={{ pt: 3 }}>
        {err && <Typography color="error" variant="body2" mb={1.5}>{err}</Typography>}
        <Box sx={{ display: 'flex', justifyContent: 'center', mb: 2 }}>
          <StarRating value={rating} onChange={setRating} />
        </Box>
        <Typography variant="caption" color="text.secondary" display="block" mb={2} textAlign="center">
          Rate the service 1-5 stars. Feedback goes to the owner — it never
          blocks a machine or creates a repair task.
        </Typography>
        <Box component="textarea" value={comment} rows={3}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Optional comment (what went well?)"
          aria-label="Feedback comment"
          style={{ width: '100%', padding: '10px 12px', borderRadius: 8,
            border: '1px solid', borderColor: '#8290A0',
            fontFamily: 'inherit', fontSize: 14, resize: 'vertical',
            background: 'transparent', color: 'inherit' }} />
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <Button onClick={onClose}>Skip</Button>
        <Button variant="contained" onClick={submit} disabled={busy || !rating}>
          Submit feedback
        </Button>
      </DialogActions>
    </Dialog>
  );
}
