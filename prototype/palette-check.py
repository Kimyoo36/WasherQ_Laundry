#!/usr/bin/env python3
"""WCAG contrast + CVD simulation checks for the Smart Laundry System palette."""
import math

def h2r(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def lin(c):
    c /= 255
    return c/12.92 if c <= 0.04045 else ((c+0.055)/1.055)**2.4

def lum(h):
    r, g, b = (lin(c) for c in h2r(h))
    return 0.2126*r + 0.7152*g + 0.0722*b

def cr(f, b):
    l1, l2 = lum(f), lum(b)
    return round((max(l1, l2)+0.05)/(min(l1, l2)+0.05), 2)

def row(label, f, b, minr):
    r = cr(f, b)
    print(('PASS' if r >= minr else 'FAIL') + f" {r:>5}  (need {minr})  {label}  {f} on {b}")

def rgb2lab(hex):
    r, g, b = (lin(c) for c in h2r(hex))
    X = 0.4124*r + 0.3576*g + 0.1805*b
    Y = 0.2126*r + 0.7152*g + 0.0722*b
    Z = 0.0193*r + 0.1192*g + 0.9505*b
    def f(t):
        return t**(1/3) if t > 0.008856 else 7.787*t + 16/116
    fx, fy, fz = f(X/0.95047), f(Y/1.0), f(Z/1.08883)
    return (116*fy-16, 500*(fx-fy), 200*(fy-fz))

def de(a, b):
    A, B = rgb2lab(a), rgb2lab(b)
    return round(math.dist(A, B))

def cvd(hex, M):
    r, g, b = (lin(c) for c in h2r(hex))
    vals = [sum(M[i][j]*c for j, c in enumerate((r, g, b))) for i in range(3)]
    out = []
    for c in vals:
        c = min(1, max(0, c))
        v = 12.92*c if c <= 0.0031308 else 1.055*c**(1/2.4) - 0.055
        out.append(round(v*255))
    return '#%02X%02X%02X' % tuple(out)

DEU = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672506, 0.047413], [-0.011820, 0.050276, 0.961535]]
PRO = [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]

BLUE = {50:'#EAF4FB',100:'#D5E8F6',200:'#AED3EC',300:'#7FB6DF',400:'#4D96CF',500:'#2178BC',600:'#1660A8',700:'#124E88',800:'#0F3D6B',900:'#0B2E4F'}
N = dict(white='#FFFFFF', page='#F6F9FC', border='#DCE4EC', divider='#EBF0F5', disBg='#E7EDF3',
         tp='#1B2836', ts='#46566A', tm='#5D6B7E')
ST = {
    'available': dict(solid='#1B9450', text='#0B5F31', bg='#E4F5EB'),
    'reserved':  dict(solid='#7451CE', text='#4B2E9E', bg='#EFEAFB'),
    'inuse':     dict(solid='#2178BC', text='#11497C', bg='#E3F0FA'),
    'finished':  dict(solid='#A36600', text='#7A4F06', bg='#FCF1D4'),
    'ooo':       dict(solid='#D64550', text='#A32430', bg='#FBE7E8'),
    'unknown':   dict(solid='#6E7E8F', text='#47566A', bg='#EEF2F6'),
}

print('=== TEXT ON WHITE / PAGE ===')
row('text-primary', N['tp'], N['white'], 4.5); row('text-primary', N['tp'], N['page'], 4.5)
row('text-secondary', N['ts'], N['white'], 4.5); row('text-secondary', N['ts'], N['page'], 4.5)
row('text-muted', N['tm'], N['white'], 4.5); row('text-muted', N['tm'], N['page'], 4.5)
for p in ['#74818F','#6E7C8B']:
    row('placeholder '+p, p, N['white'], 4.5)
print(f"   disabled text #8A98A8 (exempt, reference): {cr('#8A98A8', N['disBg'])} on disabled bg, {cr('#8A98A8', N['white'])} on white")
row('link blue-600 on white', BLUE[600], N['white'], 4.5)
row('link blue-600 on page', BLUE[600], N['page'], 4.5)
row('outline-btn text blue-700', BLUE[700], N['white'], 4.5)
row('outline-btn hover on blue-50', BLUE[700], BLUE[50], 4.5)
row('focus ring blue-500 vs white (UI)', BLUE[500], N['white'], 3)
row('focus ring blue-500 vs page (UI)', BLUE[500], N['page'], 3)
row('border blue-500 vs white (UI)', BLUE[500], N['white'], 3)

print('=== PRIMARY BUTTON ===')
row('white on blue-600', N['white'], BLUE[600], 4.5)
row('white on blue-700 (hover)', N['white'], BLUE[700], 4.5)
row('white on blue-800 (pressed)', N['white'], BLUE[800], 4.5)

print('=== STATUS ===')
for k, v in ST.items():
    row(k+' text on tint', v['text'], v['bg'], 4.5)
    row(k+' solid icon on white (UI)', v['solid'], N['white'], 3)
    row(k+' solid icon on tint (UI)', v['solid'], v['bg'], 3)

print('=== FEEDBACK ===')
row('success text on tint', ST['available']['text'], ST['available']['bg'], 4.5)
row('warning text on tint', '#85530A', '#FCF3D8', 4.5)
row('error text on tint', ST['ooo']['text'], ST['ooo']['bg'], 4.5)
row('info text on tint', BLUE[800], BLUE[50], 4.5)
row('gold voucher text on tint', '#7A5405', '#FAF0D2', 4.5)
row('gold solid on white (UI)', '#9A741A', N['white'], 3)
row('gold solid on tint (UI)', '#9A741A', '#FAF0D2', 3)
row('white on error solid (badge)', N['white'], ST['ooo']['solid'], 4.5)
row('white on success solid (toast)', N['white'], ST['available']['solid'], 4.5)
row('tint-text on success solid (toast)', '#E4F5EB', ST['available']['solid'], 4.5)
row('tint-text on error solid (banner)', '#FBE7E8', ST['ooo']['solid'], 4.5)
row('white on info solid', N['white'], BLUE[600], 4.5)

print('=== DARK MODE CORE ===')
row('dark text on dark card', '#E8EEF5', '#14202D', 4.5)
row('dark text on dark page', '#E8EEF5', '#0D1520', 4.5)
row('dark secondary on card', '#B0BCC9', '#14202D', 4.5)
row('dark primary text blue-300 on card', '#AED3EC', '#14202D', 4.5)
row('dark btn: dark text on blue-400', BLUE[900], BLUE[400], 4.5)
row('dark btn: white on blue-600 (fallback)', N['white'], BLUE[600], 4.5)
row('dark: white on blue-500', N['white'], BLUE[500], 4.5)
row('dark available text on dark tint', '#7BD9A0', '#14291E', 4.5)
row('dark finished text on dark tint', '#E5C36A', '#2E2410', 4.5)
row('dark error text on dark tint', '#F1999E', '#2E1A1C', 4.5)

print('=== CVD: status solids pairwise dE76 (normal / protan / deuter) ===')
keys = list(ST)
for i in range(len(keys)):
    for j in range(i+1, len(keys)):
        a, b = ST[keys[i]]['solid'], ST[keys[j]]['solid']
        pa, pb = cvd(a, PRO), cvd(b, PRO)
        da, db = cvd(a, DEU), cvd(b, DEU)
        print(f"{keys[i]:>10} vs {keys[j]:<10} {de(a,b):>5} / P {de(pa,pb):>4} / D {de(da,db):>4}   (P: {pa} {pb}, D: {da} {db})")
print('--- brand blue-500 vs available green: normal %s, P %s, D %s' % (
    de(BLUE[500], ST['available']['solid']),
    de(cvd(BLUE[500], PRO), cvd(ST['available']['solid'], PRO)),
    de(cvd(BLUE[500], DEU), cvd(ST['available']['solid'], DEU))))
print('--- in-use blue vs reserved purple: normal %s, P %s, D %s' % (
    de(ST['inuse']['solid'], ST['reserved']['solid']),
    de(cvd(ST['inuse']['solid'], PRO), cvd(ST['reserved']['solid'], PRO)),
    de(cvd(ST['inuse']['solid'], DEU), cvd(ST['reserved']['solid'], DEU))))
print('--- luminance of status solids: ' + ', '.join(f"{k} {lum(ST[k]['solid']):.3f}" for k in keys))
print('--- luminance of status tints:   ' + ', '.join(f"{k} {lum(ST[k]['bg']):.3f}" for k in keys))

print('=== sequential blue scale (heat map) ===')
for s in [50,100,200,300,400,500,600,700,800,900]:
    print(s, BLUE[s], 'lum', round(lum(BLUE[s]), 3))
print('=== categorical on white (marks ~3:1 ideal) ===')
for c in ['#2178BC','#12A5A0','#E6A11A','#7451CE','#64748B','#D95F69']:
    print(c, 'on white', cr(c, N['white']))
