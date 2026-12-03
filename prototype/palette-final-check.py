#!/usr/bin/env python3
"""Final verification of the Smart Laundry System palette (WCAG AA + CVD)."""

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
    import math
    return round(math.dist(rgb2lab(a), rgb2lab(b)))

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
N = dict(white='#FFFFFF', page='#F6F9FC', border='#DCE4EC', divider='#EBF0F5', disBg='#E7EDF3', disText='#8A98A8',
         tp='#1B2836', ts='#46566A', tm='#5D6B7E', ph='#63717F')
ST = {
    'available': dict(solid='#1B9450', text='#0B5F31', bg='#E4F5EB'),
    'reserved':  dict(solid='#7451CE', text='#4B2E9E', bg='#EFEAFB'),
    'inuse':     dict(solid='#2178BC', text='#11497C', bg='#E3F0FA'),
    'finished':  dict(solid='#A36600', text='#7A4F06', bg='#FCF1D4'),
    'ooo':       dict(solid='#AB2E5E', text='#7E2849', bg='#FAE7EC'),
    'unknown':   dict(solid='#6E7E8F', text='#47566A', bg='#EEF2F6'),
}
FB = dict(success=(ST['available']['text'], ST['available']['bg']),
          warning=('#7A4F06', '#FCF1D4'),
          error=('#7E2849', '#FAE7EC'),
          info=('#0F3D6B', '#EAF4FB'))
GOLD = dict(solid='#9A741A', text='#7A5405', bg='#FAF0D2')
D = dict(page='#0D1520', card='#14202D', border='#263949', text='#E8EEF5', sec='#B0BCC9', mut='#93A1B0',
         avT='#7BD9A0', avBg='#14291E', fiT='#E5C36A', fiBg='#2E2410', erT='#F1999E', erBg='#2E1A1C',
         rsT='#C3B2F5', rsBg='#231B3A', unT='#AEB9C6', unBg='#1A2632', buT='#9CC6E8', buBg='#11293D')

print('=== TEXT / NEUTRALS ===')
row('text-primary on white', N['tp'], '#FFFFFF', 4.5); row('text-primary on page', N['tp'], N['page'], 4.5)
row('text-secondary on white', N['ts'], '#FFFFFF', 4.5); row('text-secondary on page', N['ts'], N['page'], 4.5)
row('text-muted on white', N['tm'], '#FFFFFF', 4.5); row('text-muted on page', N['tm'], N['page'], 4.5)
row('placeholder on white', N['ph'], '#FFFFFF', 4.5)
row('link blue-600 on white', BLUE[600], '#FFFFFF', 4.5); row('link blue-600 on page', BLUE[600], N['page'], 4.5)
row('outline text blue-700 on white', BLUE[700], '#FFFFFF', 4.5)
row('outline hover blue-700 on blue-50', BLUE[700], BLUE[50], 4.5)
row('focus ring blue-500 vs white', BLUE[500], '#FFFFFF', 3)
row('focus ring blue-500 vs page', BLUE[500], N['page'], 3)
print(f"   disabled: text #8A98A8 on bg #E7EDF3 = {cr(N['disText'], N['disBg'])} (WCAG-exempt, reference only)")
print(f"   border #DCE4EC vs white = {cr('#DCE4EC','#FFFFFF')} (non-text, exempt)")
print(f"   divider #EBF0F5 vs white = {cr('#EBF0F5','#FFFFFF')} (non-text, exempt)")

print('=== PRIMARY BUTTON ===')
row('white on blue-600', '#FFFFFF', BLUE[600], 4.5)
row('white on blue-700 hover', '#FFFFFF', BLUE[700], 4.5)
row('white on blue-800 pressed', '#FFFFFF', BLUE[800], 4.5)

print('=== STATUS ===')
for k, v in ST.items():
    row(k+' text on tint', v['text'], v['bg'], 4.5)
    row(k+' icon solid on white', v['solid'], '#FFFFFF', 3)
    row(k+' icon solid on tint', v['solid'], v['bg'], 3)
row('ooo white text on solid (badge)', '#FFFFFF', ST['ooo']['solid'], 4.5)

print('=== FEEDBACK ===')
for k, (t, b) in FB.items():
    row(k+' text on tint', t, b, 4.5)
row('white on error solid (payment failed banner)', '#FFFFFF', ST['ooo']['solid'], 4.5)
row('white on info solid (alert)', '#FFFFFF', BLUE[600], 4.5)
row('gold text on tint (voucher)', GOLD['text'], GOLD['bg'], 4.5)
row('gold icon on tint', GOLD['solid'], GOLD['bg'], 3)
row('gold icon on white', GOLD['solid'], '#FFFFFF', 3)

print('=== CHART CATEGORICAL (marks on white, need 3) ===')
CAT = [('blue', '#2178BC'), ('teal', '#0E7C78'), ('amber', '#B37F0A'), ('slate', '#64748B'), ('purple', '#7451CE'), ('red', '#AB2E5E')]
for k, c in CAT:
    row('chart-'+k, c, '#FFFFFF', 3)

print('=== DARK MODE ===')
row('dark text on card', D['text'], D['card'], 4.5); row('dark text on page', D['text'], D['page'], 4.5)
row('dark secondary on card', D['sec'], D['card'], 4.5); row('dark muted on card', D['mut'], D['card'], 4.5)
row('dark link/blue-300 on card', BLUE[200], D['card'], 4.5)
row('dark focus ring blue-400 vs card', BLUE[400], D['card'], 3)
row('white on blue-600 dark btn', '#FFFFFF', BLUE[600], 4.5)
row('dark av text on tint', D['avT'], D['avBg'], 4.5); row('dark bu text on tint', D['buT'], D['buBg'], 4.5)
row('dark rs text on tint', D['rsT'], D['rsBg'], 4.5); row('dark un text on tint', D['unT'], D['unBg'], 4.5)
row('dark fi text on tint', D['fiT'], D['fiBg'], 4.5); row('dark er text on tint', D['erT'], D['erBg'], 4.5)

print('=== CVD: status solids pairwise dE76 (normal / protan / deutan) ===')
keys = list(ST)
for i in range(len(keys)):
    for j in range(i+1, len(keys)):
        a, b = ST[keys[i]]['solid'], ST[keys[j]]['solid']
        print(f"{keys[i]:>10} vs {keys[j]:<10} {de(a,b):>4} / P {de(cvd(a,PRO),cvd(b,PRO)):>3} / D {de(cvd(a,DEU),cvd(b,DEU)):>3}")
print('brand blue-500 vs available: %s / P %s / D %s' % (de(BLUE[500], ST['available']['solid']),
      de(cvd(BLUE[500],PRO), cvd(ST['available']['solid'],PRO)), de(cvd(BLUE[500],DEU), cvd(ST['available']['solid'],DEU))))
print('luminance: ' + ', '.join(f"{k}={lum(ST[k]['solid']):.3f}" for k in keys))

print('=== CVD: chart palette adjacent in recommended order ===')
for i in range(len(CAT)-1):
    a, b = CAT[i][1], CAT[i+1][1]
    print(f"{CAT[i][0]:>6} vs {CAT[i+1][0]:<7} D {de(cvd(a,DEU),cvd(b,DEU)):>3}  P {de(cvd(a,PRO),cvd(b,PRO)):>3}")
