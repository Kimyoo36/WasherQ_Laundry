import { useEffect, useState } from 'react';
import { Box, Card, CardContent, Typography, Stack, Chip, Skeleton } from '@mui/material';
import { Insights, WbSunny } from '@mui/icons-material';
import {
  Chart as ChartJS, CategoryScale, LinearScale, BarElement,
  Tooltip as ChartTooltip, Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import api from '../api';

ChartJS.register(CategoryScale, LinearScale, BarElement, ChartTooltip, Legend);

/* "Best time to do laundry": occupancy by hour + quietest-hours pick. */
export default function PeakHoursCard({ compact = false }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get('/board/peak-hours/').then(({ data }) => setData(data)).catch(() => {});
  }, []);

  return (
    <Card variant="outlined" sx={{ borderRadius: 3 }} component="section"
      aria-label="Busiest hours forecast">
      <CardContent sx={{ p: compact ? 1.5 : 2, '&:last-child': { pb: compact ? 1.5 : 2 } }}>
        <Stack direction="row" alignItems="center" spacing={1} mb={1}>
          <Insights color="primary" fontSize="small" />
          <Typography fontWeight={700} fontSize={compact ? 13 : 15}>Busiest hours</Typography>
          <Box sx={{ flexGrow: 1 }} />
          <Chip size="small" variant="outlined"
            label={data ? (data.is_weekend ? 'weekend' : 'weekday') : '…'} />
        </Stack>

        {!data ? (
          <Skeleton variant="rounded" height={compact ? 100 : 130} />
        ) : (
          <>
            <Stack direction="row" spacing={0.7} alignItems="center" mb={1.5}
              sx={{ bgcolor: 'action.hover', borderRadius: 2, p: 1 }}>
              <WbSunny sx={{ fontSize: 18, color: 'text.secondary' }} />
              <Box>
                <Typography variant="caption" color="text.secondary" fontWeight={700}
                  display="block">Quietest hours today</Typography>
                <Typography variant="body2" fontWeight={700}>
                  {data.quietest_hours?.join(' · ') || '—'}
                </Typography>
              </Box>
            </Stack>
            <Box sx={{ height: compact ? 110 : 150 }}>
              <Bar
                data={{
                  labels: data.labels,
                  datasets: [
                    { label: 'Weekday', data: data.weekday,
                      backgroundColor: '#2178BC', borderRadius: 3, barPercentage: 0.7 },
                    { label: 'Weekend', data: data.weekend,
                      backgroundColor: '#7451CE', borderRadius: 3, barPercentage: 0.7 },
                  ],
                }}
                options={{
                  responsive: true, maintainAspectRatio: false,
                  plugins: { legend: { display: true, position: 'bottom',
                    labels: { boxWidth: 10, font: { size: 10 } } } },
                  scales: {
                    x: { grid: { display: false }, ticks: { font: { size: 8 }, maxRotation: 0, autoSkip: true } },
                    y: { beginAtZero: true, suggestedMax: 100,
                      ticks: { callback: (v) => v + '%', font: { size: 9 } } },
                  },
                }}
              />
            </Box>
          </>
        )}
      </CardContent>
    </Card>
  );
}
