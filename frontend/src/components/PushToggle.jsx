import { useEffect, useState } from 'react';
import { FormControlLabel, Switch, Tooltip, Typography } from '@mui/material';
import { NotificationsActive, Notifications } from '@mui/icons-material';
import api from '../api';

const urlBase64ToUint8Array = (b64) => {
  const padding = '='.repeat((4 - (b64.length % 4)) % 4);
  const base64 = (b64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

/* Web push opt-in. In dev (no VAPID key on the server) it gracefully falls
   back to in-app notifications: the switch still works, we just don't ask the
   browser for a push subscription. */
export default function PushToggle({ defaultOn = false }) {
  const [on, setOn] = useState(defaultOn);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    const ok = 'serviceWorker' in navigator && 'PushManager' in window;
    setSupported(ok);
    const saved = localStorage.getItem('ukm-push') === '1';
    setOn(saved);
  }, []);

  const toggle = async (e) => {
    const next = e.target.checked;
    setOn(next);
    localStorage.setItem('ukm-push', next ? '1' : '0');
    if (!supported) return; // in-app fallback only

    try {
      const reg = await navigator.serviceWorker.ready;
      if (next) {
        // ask the server for its public VAPID key
        const { data } = await api.get('/push/key/').catch(() => ({ data: null }));
        if (data && data.public_key) {
          const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(data.public_key),
          });
          await api.post('/push/subscribe/', sub.toJSON());
        } else {
          // no VAPID configured (dev): keep in-app notifications only
        }
      } else {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await api.post('/push/unsubscribe/', { endpoint: sub.endpoint });
          await sub.unsubscribe();
        }
      }
    } catch {
      // permission denied or network error: revert the switch, stay in-app
      setOn(!next);
      localStorage.setItem('ukm-push', !next ? '1' : '0');
    }
  };

  return (
    <Tooltip title={supported
      ? 'Get alerts on your phone — even with the site closed.'
      : 'In-app alerts (this browser/device does not support web push).'}>
      <FormControlLabel
        control={
          <Switch checked={on} onChange={toggle} size="small"
            color="primary" icon={<Notifications fontSize="small" />}
            checkedIcon={<NotificationsActive fontSize="small" />} />
        }
        label={<Typography variant="body2" fontWeight={600}>Alerts on this device</Typography>}
      />
    </Tooltip>
  );
}
