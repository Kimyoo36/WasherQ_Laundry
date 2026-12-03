import { createTheme } from '@mui/material/styles';

/*
 * UKM-inspired palette: deep UKM blue primary on near-white surfaces,
 * status colours verified for WCAG AA + colour-blind distinguishability
 * (same token set as the palette design document).
 */
const tokens = {
  primary: {
    50: '#EAF4FB', 100: '#D5E8F6', 200: '#AED3EC', 300: '#7FB6DF',
    400: '#4D96CF', 500: '#2178BC', 600: '#1660A8', 700: '#124E88',
    800: '#0F3D6B', 900: '#0B2E4F',
  },
  status: {
    available: { solid: '#1B9450', bg: '#E4F5EB', text: '#0B5F31' },
    reserved:  { solid: '#7451CE', bg: '#EFEAFB', text: '#4B2E9E' },
    in_use:    { solid: '#2178BC', bg: '#E3F0FA', text: '#11497C' },
    finished:  { solid: '#A36600', bg: '#FCF1D4', text: '#7A4F06' },
    out_of_order: { solid: '#AB2E5E', bg: '#FAE7EC', text: '#7E2849' },
    unknown:   { solid: '#6E7E8F', bg: '#EEF2F6', text: '#47566A' },
  },
  feedback: {
    success: { solid: '#1B9450', bg: '#E4F5EB', text: '#0B5F31' },
    warning: { solid: '#A36600', bg: '#FCF1D4', text: '#7A4F06' },
    error:   { solid: '#AB2E5E', bg: '#FAE7EC', text: '#7E2849' },
    info:    { solid: '#1660A8', bg: '#EAF4FB', text: '#0F3D6B' },
    voucher: { solid: '#9A741A', bg: '#FAF0D2', text: '#7A5405' },
  },
  chart: ['#2178BC', '#0E7C78', '#B37F0A', '#64748B', '#7451CE', '#AB2E5E'],
  text: { primary: '#1B2836', secondary: '#46566A', muted: '#5D6B7E', placeholder: '#63717F' },
  border: { subtle: '#DCE4EC', strong: '#8290A0' },
  page: '#F6F9FC',
};

export const lightTheme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: tokens.primary[600], dark: tokens.primary[700], light: tokens.primary[400] },
    secondary: { main: tokens.status.reserved.solid },
    success: { main: tokens.status.available.solid, contrastText: '#FFFFFF' },
    warning: { main: tokens.status.finished.solid },
    error: { main: tokens.status.out_of_order.solid, contrastText: '#FFFFFF' },
    info: { main: tokens.primary[600] },
    background: { default: tokens.page, paper: '#FFFFFF' },
    text: tokens.text,
    divider: tokens.border.subtle,
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif',
    h4: { fontWeight: 700 },
    h5: { fontWeight: 700 },
    h6: { fontWeight: 700 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: { borderRadius: 10, paddingTop: 8, paddingBottom: 8 },
        sizeLarge: { paddingTop: 11, paddingBottom: 11 },
      },
    },
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiCard: { styleOverrides: { root: { border: `1px solid ${tokens.border.subtle}` } } },
  },
});

export const darkTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: tokens.primary[600], light: tokens.primary[300], dark: tokens.primary[800] },
    secondary: { main: tokens.status.reserved.solid },
    success: { main: tokens.status.available.solid },
    warning: { main: tokens.status.finished.solid },
    error: { main: tokens.status.out_of_order.solid },
    info: { main: tokens.primary[400] },
    background: { default: '#0D1520', paper: '#14202D' },
    divider: '#263949',
  },
  shape: { borderRadius: 12 },
  typography: lightTheme.typography,
  components: {
    MuiButton: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiTextField: { defaultProps: { size: 'small' } },
  },
});

export default tokens;
