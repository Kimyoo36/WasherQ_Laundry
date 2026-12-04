import { useEffect, useState } from 'react';
import { Box, Card, CardContent, Typography, Stack, Tooltip } from '@mui/material';
import { Payment, Wash, Dry, ConfirmationNumber, Warning, AccountBalanceWallet } from '@mui/icons-material';
import api from '../api';

/* 3-tier pricing pyramid: every price in the system at a glance.
   Row 1 (apex): Wash + Dry combo. Row 2: washer | dryer. Row 3: voucher,
   penalty, wallet. Live fees come from the API so owner price changes
   propagate automatically. Colour is never the only signal — every tier has
   its label and icon. */

export default function PricingTriangle({ compact = false, washerFee, dryerFee }) {
  const [fees, setFees] = useState({
    washer: Number(washerFee ?? 5),
    dryer: Number(dryerFee ?? 6),
  });

  useEffect(() => {
    if (washerFee != null && dryerFee != null) return; // explicit props win
    api.get('/public/board/').then(({ data }) => {
      const w = data.machines?.find((m) => m.machine_type === 'washer');
      const d = data.machines?.find((m) => m.machine_type === 'dryer');
      if (w && d) setFees({ washer: Number(w.fee_rm), dryer: Number(d.fee_rm) });
    }).catch(() => {});
  }, [washerFee, dryerFee]);

  const combo = fees.washer + fees.dryer;
  const rm = (n) => `RM ${Number(n) % 1 ? Number(n).toFixed(2) : Number(n)}`;

  const Tier = ({ children, width, bg, border }) => (
    <Stack direction="row" justifyContent="center" spacing={1} sx={{ width: '100%', mb: 1 }}>
      {children}
    </Stack>
  );

  const PriceChip = ({ icon, label, price, emphasis, tone, title }) => (
    <Tooltip title={title || ''}>
      <Box sx={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        px: compact ? 1 : 1.5, py: compact ? 0.75 : 1,
        borderRadius: 2, minWidth: compact ? 84 : 104, flexGrow: 1, maxWidth: 180,
        bgcolor: (t) => (tone === 'highlight'
          ? (t.palette.mode === 'dark' ? 'rgba(33,120,188,0.28)' : '#E3F0FA')
          : t.palette.mode === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(22,96,168,0.05)'),
        border: 1, borderColor: (t) => (emphasis ? t.palette.primary.main : 'divider'),
      }}>
        <Stack direction="row" spacing={0.6} alignItems="center" color="text.secondary">
          {icon}
          <Typography variant="caption" fontWeight={700} noWrap>{label}</Typography>
        </Stack>
        <Typography fontWeight={800} fontSize={compact ? 14 : 16} sx={{
          color: (t) => (tone === 'highlight'
            ? (t.palette.mode === 'dark' ? '#AED3EC' : '#11497C')
            : t.palette.text.primary),
        }}>
          {price}
        </Typography>
        {emphasis && <Typography variant="caption" color="primary" fontWeight={700}>best value</Typography>}
      </Box>
    </Tooltip>
  );

  return (
    <Card variant="outlined" sx={{ borderRadius: 3, width: '100%' }} component="section"
      aria-label="Laundry pricing">
      <CardContent sx={{ p: compact ? 1.5 : 2, '&:last-child': { pb: compact ? 1.5 : 2 } }}>
        <Stack direction="row" alignItems="center" spacing={1} mb={compact ? 1 : 1.5}>
          <Payment color="primary" fontSize="small" />
          <Typography fontWeight={700} fontSize={compact ? 13 : 15}>Pricing</Typography>
        </Stack>

        {/* Row 1 — apex: combo */}
        <Tier>
          <PriceChip
            icon={<><Wash fontSize="small" /><Dry fontSize="small" /></>}
            label="Wash + Dry Combo" price={rm(combo)} emphasis tone="highlight"
            title={`Wash (RM ${fees.washer}) + Dry (RM ${fees.dryer}), auto-handoff to a dryer`} />
        </Tier>

        {/* Row 2 — washer | dryer */}
        <Tier>
          <PriceChip icon={<Wash fontSize="small" />} label={`Washer · 45 min`} price={rm(fees.washer)} />
          <PriceChip icon={<Dry fontSize="small" />} label={`Dryer · 35 min`} price={rm(fees.dryer)} />
        </Tier>

        {/* Row 3 — voucher | penalty | wallet */}
        <Tier>
          <PriceChip icon={<ConfirmationNumber fontSize="small" />} label="Loyalty Voucher"
            price="− RM 1" title="Issued automatically every 10 completed uses; reduces one wash fee" />
          <PriceChip icon={<Warning fontSize="small" />} label="Late Penalty"
            price="RM 1" title="Charged once if clothes are not collected within 20 minutes" />
          <PriceChip icon={<AccountBalanceWallet fontSize="small" />} label="Wallet & Refund"
            price="RM 0 fee" tone="highlight"
            title="Campus Wallet payments and automatic mid-cycle fault refunds cost no extra fee" />
        </Tier>

        <Typography variant="caption" color="text.secondary" display="block" textAlign="center" mt={0.5}>
          Fees include detergent. Prices set by the owner.
        </Typography>
      </CardContent>
    </Card>
  );
}
