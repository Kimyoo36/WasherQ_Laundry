import { useEffect, useState } from 'react';
import {
  Snackbar, Alert, Button, Box, Typography, IconButton, Chip,
} from '@mui/material';
import { IosShare, InstallMobile, Close } from '@mui/icons-material';

/* PWA install prompt + iOS "Add to Home Screen" hint.
   iOS Safari has no beforeinstallprompt; web push on iOS requires the
   Home Screen install, so iPhone users get explicit instructions. */

function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

export default function PwaPrompt() {
  const [deferred, setDeferred] = useState(null);
  const [showIOS, setShowIOS] = useState(false);
  const [dismissed, setDismissed] = useState(
    () => sessionStorage.getItem('ukm-pwa-dismissed') === '1'
  );

  useEffect(() => {
    // Register the service worker only in production: Vite's dev server must
    // never sit behind a cache-first SW (stale-shell bugs during development).
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    const onPrompt = (e) => {
      e.preventDefault();
      setDeferred(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    if (isIOS() && !isStandalone()) {
      const t = setTimeout(() => setShowIOS(true), 2500);
      return () => { clearTimeout(t); window.removeEventListener('beforeinstallprompt', onPrompt); };
    }
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const close = () => {
    setDismissed(true);
    setDeferred(null);
    setShowIOS(false);
    sessionStorage.setItem('ukm-pwa-dismissed', '1');
  };

  const install = async () => {
    if (!deferred) return;
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome === 'accepted') close();
    setDeferred(null);
  };

  if (dismissed || isStandalone()) return null;

  if (deferred) {
    return (
      <Snackbar open anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert
          icon={<InstallMobile fontSize="inherit" />}
          severity="info" variant="filled"
          action={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Button color="inherit" size="small" onClick={install}>Install app</Button>
              <IconButton size="small" color="inherit" onClick={close}><Close fontSize="small" /></IconButton>
            </Box>
          }
        >
          Install Online Laundry UKM on your phone for faster access.
        </Alert>
      </Snackbar>
    );
  }

  if (showIOS) {
    return (
      <Snackbar open anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert
          severity="info"
          action={<IconButton size="small" onClick={close}><Close fontSize="small" /></IconButton>}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <IosShare fontSize="small" />
            <span>
              On your iPhone: tap <b>Share</b>, then <b>Add to Home Screen</b> to get app
              notifications when your laundry is done.
            </span>
          </Box>
        </Alert>
      </Snackbar>
    );
  }
  return null;
}
