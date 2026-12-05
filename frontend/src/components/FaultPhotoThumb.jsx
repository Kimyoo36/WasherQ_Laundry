import { useState } from 'react';
import { Box, Dialog, DialogContent, IconButton, Typography } from '@mui/material';
import { Close, BrokenImage } from '@mui/icons-material';

/* Fault-report evidence photo: rounded thumbnail + full-size lightbox.
 * Static seeded paths (/faults/...) and uploaded media (/media/...) both work. */
export default function FaultPhotoThumb({ src, alt = 'Fault photo', size = 56 }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);

  if (!src || broken) {
    return alt ? (
      <Box sx={{
        width: size, height: size, borderRadius: 2, bgcolor: 'action.hover',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }} title="No photo attached">
        <BrokenImage color="disabled" fontSize="small" />
      </Box>
    ) : null;
  }

  return (
    <>
      <Box
        component="img" src={src} alt={alt} loading="lazy"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        onError={() => setBroken(true)}
        aria-label={`${alt} — click to enlarge`}
        sx={{
          width: size, height: size, objectFit: 'cover', borderRadius: 2,
          cursor: 'zoom-in', border: 1, borderColor: 'divider',
          display: 'block', flexShrink: 0,
        }}
      />
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="md" fullWidth>
        <DialogContent sx={{ p: 0, position: 'relative', bgcolor: 'rgba(0,0,0,0.9)' }}>
          <IconButton
            onClick={() => setOpen(false)} aria-label="Close photo preview"
            sx={{ position: 'absolute', top: 8, right: 8, color: '#fff', zIndex: 1,
              bgcolor: 'rgba(0,0,0,0.45)' }}>
            <Close />
          </IconButton>
          <Box
            component="img" src={src} alt={alt}
            onError={() => setBroken(true)}
            sx={{ width: '100%', maxHeight: '80vh', objectFit: 'contain', display: 'block' }} />
          <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.8)', p: 1.5, display: 'block' }}>
            {alt}
          </Typography>
        </DialogContent>
      </Dialog>
    </>
  );
}
