/* Smart Laundry System — dependency-free SVG charts using the palette tokens. */

const Charts = (function () {
  'use strict';

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  const SEQ = ['--color-primary-50', '--color-primary-100', '--color-primary-200', '--color-primary-300',
    '--color-primary-400', '--color-primary-500', '--color-primary-600', '--color-primary-700',
    '--color-primary-800', '--color-primary-900'];

  function el(tag, attrs, children) {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    (children || []).forEach(c => n.appendChild(c));
    return n;
  }

  // ---- line chart: two series ----
  function line(container, opts) {
    const W = opts.width || 560, H = opts.height || 220;
    const pad = { l: 34, r: 12, t: 14, b: 26 };
    const series = opts.series; // [{name, values[], color}]
    const labels = opts.labels;
    const n = labels.length;
    const max = Math.max(1, ...series.flatMap(s => s.values));

    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.title || 'line chart' });
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
    const x = i => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = v => pad.t + ih - (v / max) * ih;

    // gridlines
    for (let g = 0; g <= 3; g++) {
      const gy = pad.t + (ih * g) / 3;
      svg.appendChild(el('line', { x1: pad.l, x2: W - pad.r, y1: gy, y2: gy, stroke: css('--color-border-divider'), 'stroke-width': 1 }));
      const val = Math.round(max - (max * g) / 3);
      const t = el('text', { x: pad.l - 6, y: gy + 4, 'text-anchor': 'end', 'font-size': 10, fill: css('--color-text-muted') });
      t.textContent = val;
      svg.appendChild(t);
    }
    // x labels (every other on small n)
    labels.forEach((lb, i) => {
      if (n > 8 && i % 2 === 1) return;
      const t = el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', 'font-size': 10, fill: css('--color-text-muted') });
      t.textContent = lb;
      svg.appendChild(t);
    });

    series.forEach(s => {
      const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
      const area = el('polygon', {
        points: `${pad.l},${pad.t + ih} ${pts} ${x(n - 1)},${pad.t + ih}`,
        fill: s.fill === false ? 'none' : s.color, opacity: s.fill === false ? 0 : 0.10,
      });
      if (area.getAttribute('fill') !== 'none') svg.appendChild(area);
      svg.appendChild(el('polyline', { points: pts, fill: 'none', stroke: s.color, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      s.values.forEach((v, i) => svg.appendChild(el('circle', { cx: x(i), cy: y(v), r: 2.6, fill: s.color })));
    });

    container.innerHTML = '';
    container.appendChild(svg);
    const legend = document.createElement('div');
    legend.className = 'legend';
    series.forEach(s => {
      const sp = document.createElement('span');
      sp.innerHTML = `<i style="background:${s.color}"></i>${s.name}`;
      legend.appendChild(sp);
    });
    container.appendChild(legend);
  }

  // ---- grouped/stacked bars ----
  function bars(container, opts) {
    const W = opts.width || 560, H = opts.height || 210;
    const pad = { l: 34, r: 12, t: 12, b: 30 };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.title || 'bar chart' });
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
    const groups = opts.groups; // [{label, values: [{v, color, name}]}]
    const max = Math.max(1, ...groups.flatMap(g => g.values.reduce((a, b) => a + b.v, 0)));
    const gw = iw / groups.length;

    for (let g = 0; g <= 3; g++) {
      const gy = pad.t + (ih * g) / 3;
      svg.appendChild(el('line', { x1: pad.l, x2: W - pad.r, y1: gy, y2: gy, stroke: css('--color-border-divider') }));
      const t = el('text', { x: pad.l - 6, y: gy + 4, 'text-anchor': 'end', 'font-size': 10, fill: css('--color-text-muted') });
      t.textContent = Math.round(max - (max * g) / 3);
      svg.appendChild(t);
    }

    groups.forEach((g, gi) => {
      const total = g.values.reduce((a, b) => a + b.v, 0);
      let acc = 0;
      const bw = Math.min(38, gw * 0.55);
      const bx = pad.l + gi * gw + (gw - bw) / 2;
      g.values.forEach(v => {
        if (!v.v) return;
        const h = (v.v / max) * ih;
        const yTop = pad.t + ih - (acc + v.v) / max * ih;
        svg.appendChild(el('rect', { x: bx, y: yTop, width: bw, height: h, rx: 3, fill: v.color }));
        acc += v.v;
      });
      const t = el('text', { x: bx + bw / 2, y: H - 9, 'text-anchor': 'middle', 'font-size': 10.5, fill: css('--color-text-muted'), 'font-weight': 600 });
      t.textContent = g.label;
      svg.appendChild(t);
      if (opts.showTotal) {
        const tv = el('text', { x: bx + bw / 2, y: pad.t + ih - (total / max) * ih - 5, 'text-anchor': 'middle', 'font-size': 10.5, fill: css('--color-text-secondary'), 'font-weight': 700 });
        tv.textContent = total;
        svg.appendChild(tv);
      }
    });

    container.innerHTML = '';
    container.appendChild(svg);
    const legend = document.createElement('div');
    legend.className = 'legend';
    (opts.legend || []).forEach(s => {
      const sp = document.createElement('span');
      sp.innerHTML = `<i style="background:${s.color}"></i>${s.name}`;
      legend.appendChild(sp);
    });
    container.appendChild(legend);
  }

  // ---- heat map: sequential blue, hours x days ----
  function heat(container, opts) {
    const days = opts.days;      // array of day labels (rows, oldest first)
    const hours = opts.hours;    // hour labels (cols)
    const data = opts.data;      // fn(dayIdx, hour) -> number
    const counts = [];
    days.forEach((_, di) => hours.forEach((_, hi) => counts.push(data(di, hi))));
    const max = Math.max(1, ...counts);

    const wrap = document.createElement('div');
    const grid = document.createElement('div');
    grid.className = 'heat-grid';
    grid.style.gridTemplateColumns = `44px repeat(${hours.length}, 1fr)`;
    hours.forEach(h => {
      const hd = document.createElement('div');
      hd.className = 'heat-label';
      hd.style.justifyContent = 'center';
      hd.style.display = 'flex';
      hd.textContent = h;
      grid.appendChild(hd);
    });
    days.forEach((dl, di) => {
      const lab = document.createElement('div');
      lab.className = 'heat-label';
      lab.textContent = dl;
      grid.appendChild(lab);
      hours.forEach((_, hi) => {
        const v = data(di, hi);
        const idx = v === 0 ? 1 : Math.min(9, 1 + Math.ceil((v / max) * 8));
        const cell = document.createElement('div');
        cell.className = 'heat-cell';
        cell.style.background = css(SEQ[idx]);
        cell.style.color = idx <= 3 ? css('--color-text-secondary') : '#FFFFFF';
        cell.title = `${dl} ${hours[hi]}:00 — ${v} uses`;
        cell.textContent = v || '';
        grid.appendChild(cell);
      });
    });
    wrap.appendChild(grid);

    // scale legend
    const legend = document.createElement('div');
    legend.className = 'legend';
    legend.style.marginTop = '8px';
    const lo = document.createElement('span'); lo.textContent = 'quiet';
    legend.appendChild(lo);
    SEQ.slice(1, 10).forEach(name => {
      const i = document.createElement('i');
      i.style.background = css(name);
      legend.appendChild(i);
    });
    const hi = document.createElement('span'); hi.textContent = 'busy';
    legend.appendChild(hi);
    wrap.appendChild(legend);

    container.innerHTML = '';
    container.appendChild(wrap);
  }

  return { line, bars, heat, css };
})();
