import { useEffect, useState } from 'react';
import { Box, Card, CardContent, Typography, Stack, Tooltip } from '@mui/material';
import { Payment, Wash, Dry, ConfirmationNumber, Warning, AccountBalanceWallet } from '@mui/icons-material';
import api from '../api';

/* Pricing card: a symmetric top-to-bottom list of every price in the system.
   Fees sync live from the API (owner price changes propagate automatically);
   explicit washerFee/dryerFee props take precedence. */
export default function PricingTriangle({ compact = false, washerFee, dryerFee }) {
  const [fees, setFees] = useState({
    washer: Number(washerFee ?? 5),
    dryer: Number(dryerFee ?? 6),
  });

  useEffect(() => {
    if (washerFee != null && dryerFee != null) {
      setFees({ washer: Number(washerFee), dryer: Number(dryerFee) });
      return; // explicit props win
    }
    api.get('/public/board/').then(({ data }) => {
      const w = data.machines?.find((m) => m.machine_type === 'washer');
      const d = data.machines?.find((m) => m.machine_type === 'dryer');
      if (w && d) setFees({ washer: Number(w.fee_rm), dryer: Number(d.fee_rm) });
    }).catch(() => {});
  }, [washerFee, dryerFee]);

  const combo = fees.washer + fees.dryer;
  const rm = (n) => `RM ${Number(n) % 1 ? Number(n).toFixed(2) : Number(n)}`;

  const rows = [
    { icon: <Wash fontSize="small" />, title: 'Washer (45 min)',
      caption: 'Standard wash cycle', price: rm(fees.washer),
      tip: `One wash cycle, ${fees.washer} ringgit` },
    { icon: <Dry fontSize="small" />, title: 'Dryer (35 min)',
      caption: 'Standard dry cycle', price: rm(fees.dryer),
      tip: `One dry cycle, ${fees.dryer} ringgit` },
    { icon: <><Wash fontSize="small" /><Dry fontSize="small" /></>, title: 'Wash + Dry Combo',
      caption: 'Auto-handoff to a dryer', price: rm(combo), highlight: true,
      tip: `Wash (RM ${fees.washer}) + Dry (RM ${fees.dryer}): a dryer is held for you before the wash ends` },
    { icon: <ConfirmationNumber fontSize="small" />, title: 'Loyalty Voucher',
      caption: 'Every 10 completed uses', price: '− RM 1',
      tip: 'Issued automatically every 10th completed use; reduces one wash fee' },
    { icon: <Warning fontSize="small" />, title: 'Late Penalty',
      caption: 'If uncollected after 20 min', price: 'RM 1',
      tip: 'Charged once per cycle if clothes are not collected within 20 minutes' },
    { icon: <AccountBalanceWallet fontSize="small" />, title: 'Campus Wallet & Refund',
      caption: 'Auto-refund on mid-cycle fault', price: 'RM 0 fee', highlight: true,
      tip: 'Pay with the Campus Wallet at no extra fee; mid-cycle breakdowns are refunded automatically' },
  ];

  return (
    <Card variant="outlined" sx={{ borderRadius: 3, width: '100%', overflow: 'hidden' }}
      component="section" aria-label="Laundry pricing">
      <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
        <Stack direction="row" alignItems="center" spacing={1}
          sx={{ px: compact ? 1.5 : 2, py: compact ? 1.25 : 1.5, borderBottom: '1px solid',
            borderColor: 'divider' }}>
          <Payment color="primary" fontSize="small" />
          <Typography fontWeight={700} fontSize={compact ? 13 : 15}>Pricing</Typography>
        </Stack>

        {rows.map((r, i) => (
          <Tooltip key={r.title} title={r.tip}>
            <Stack
              direction="row" alignItems="center" spacing={1.5}
              sx={{
                px: compact ? 1.5 : 2, py: compact ? 1 : 1.25,
                ...(i < rows.length - 1
                  ? { borderBottom: '1px solid', borderColor: 'divider' } : {}),
                bgcolor: (t) => (r.highlight
                  ? (t.palette.mode === 'dark' ? 'rgba(33,120,188,0.16)' : '#E3F0FA')
                  : 'transparent'),
                minWidth: 0, cursor: 'default',
              }}>
              <Box sx={{ color: 'text.secondary', display: 'flex', flexShrink: 0 }}>
                {r.icon}
              </Box>
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography fontWeight={700} fontSize={compact ? 12.5 : 13.5}
                  sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {r.title}
                </Typography>
                <Typography variant="caption" color="text.secondary"
                  sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap' }}>
                  {r.caption}
                </Typography>
              </Box>
              <Typography fontWeight={800} fontSize={compact ? 13 : 15} flexShrink={0}
                sx={{ color: (t) => (r.highlight
                  ? (t.palette.mode === 'dark' ? '#AED3EC' : '#11497C')
                  : t.palette.text.primary) }}>
                {r.price}
              </Typography>
            </Stack>
          </Tooltip>
        ))}

        <Typography variant="caption" color="text.secondary" display="block"
          sx={{ px: 2, py: 1.25, borderTop: '1px solid', borderColor: 'divider' }}>
          Fees include detergent. Prices set by the owner.
        </Typography>
      </CardContent>
    </Card>
  );
}
