import { rs } from './day';
import { t } from './messages';

type Point = { date: string; revenue: number; expense: number };

const L = 40, R = 8, T = 10, B = 24;
const weekday = (date: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(new Date(date));
const shortDate = (date: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(date));
const short = (paise: number) => {
  const r = paise / 100;
  return r >= 100000 ? `₹${(r / 100000).toFixed(1)}L` : r >= 1000 ? `₹${Math.round(r / 1000)}k` : `₹${Math.round(r)}`;
};

// Revenue as a filled area, expenses as a line, oldest day on the left. Drawn on the server.
export function IncomeChart({ points, wide, low }: { points: Point[]; wide?: boolean; low?: boolean }) {
  const W = wide ? 900 : 420, H = wide ? 300 : low ? 115 : 200;
  const top = Math.max(1, ...points.flatMap((p) => [p.revenue, p.expense]));
  const step = Math.pow(10, Math.floor(Math.log10(top)));
  const max = Math.ceil(top / step) * step;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, points.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - Math.max(v, 0) / max);
  const line = (key: 'revenue' | 'expense') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(' ');
  const last = points.length - 1;
  const every = points.length <= 8 ? 1 : Math.ceil(points.length / 6);
  const total = (key: 'revenue' | 'expense') => points.reduce((sum, p) => sum + p[key], 0);

  return (
    <svg className={`chart reveal${wide ? ' wide' : ''}`} viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`${t.revenue} ${rs(total('revenue'))}, ${t.expenses} ${rs(total('expense'))}`}>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} className="grid" />
          <text x={L - 6} y={y(max * f) + 4} textAnchor="end">{f ? short(max * f) : '0'}</text>
        </g>
      ))}
      {points.map((p, i) => (i % every === 0 || i === last) && (i === last || last - i >= every) && (
        <text key={p.date} x={x(i)} y={H - 6} textAnchor={i === last ? 'end' : i ? 'middle' : 'start'}>
          {points.length <= 8 ? weekday(p.date) : shortDate(p.date)}
        </text>
      ))}
      <path d={`${line('revenue')} L${x(last)} ${y(0)} L${x(0)} ${y(0)}Z`} className="area" />
      <path d={line('revenue')} className="rev" />
      <path d={line('expense')} className="exp" />
      <circle cx={x(last)} cy={y(points[last].revenue)} r={5} className="dot" />
    </svg>
  );
}

// Opening, plus cash received, minus cash given out, gives the expected cash. Each step is a bar with its figure on top.
export function Waterfall({ opening, cashIn, cashOut }: { opening: number; cashIn: number; cashOut: number }) {
  const expected = opening + cashIn - cashOut;
  const steps = [
    { label: t.openingCash, from: 0, to: opening, kind: 'base', text: rs(opening) },
    { label: t.cashIn, from: opening, to: opening + cashIn, kind: 'in', text: `+${rs(cashIn)}` },
    { label: t.cashOut, from: opening + cashIn - cashOut, to: opening + cashIn, kind: 'out', text: `−${rs(cashOut)}` },
    { label: t.expectedCash, from: 0, to: expected, kind: 'total', text: rs(expected) },
  ];
  const w = 420, h = 220, top = 24, base = 180;
  const max = Math.max(1, opening + cashIn, expected);
  const y = (v: number) => base - ((base - top) * Math.max(v, 0)) / max;
  const slot = w / steps.length;
  return (
    <svg className="chart waterfall" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={steps.map((s) => `${s.label} ${s.text}`).join(', ')}>
      <line x1={0} x2={w} y1={base} y2={base} className="grid" />
      {steps.map((s, i) => {
        const x = i * slot + slot * 0.18, bw = slot * 0.64;
        const y1 = y(Math.max(s.from, s.to)), y2 = y(Math.min(s.from, s.to));
        return (
          <g key={s.label}>
            <rect x={x} y={y1} width={bw} height={Math.max(2, y2 - y1)} rx={4} className={s.kind} />
            <text x={x + bw / 2} y={y1 - 7} textAnchor="middle" className="value">{s.text}</text>
            <text x={x + bw / 2} y={base + 18} textAnchor="middle">{t.waterfallSteps[i]}</text>
          </g>
        );
      })}
    </svg>
  );
}

// A tiny trend line for a number card.
export function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values), min = Math.min(0, ...values), w = 120, h = 34;
  const x = (i: number) => (i * w) / Math.max(1, values.length - 1);
  const y = (v: number) => h - 3 - ((h - 6) * (v - min)) / Math.max(1, max - min);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path d={`${d} L${w} ${h} L0 ${h}Z`} className="area" />
      <path d={d} className="rev" />
    </svg>
  );
}

// Share of a whole, as a ring. The last slice is grey when it stands for "other".
export function Donut({ slices, centre }: { slices: { label: string; value: number }[]; centre: string }) {
  const total = slices.reduce((s, x) => s + x.value, 0) || 1;
  let done = 0;
  return (
    <svg className="donut" viewBox="0 0 42 42" role="img" aria-label={slices.map((s) => `${s.label} ${Math.round((s.value / total) * 100)}%`).join(', ')}>
      <circle cx="21" cy="21" r="15.9155" className="track" />
      {slices.map((s, i) => {
        const pct = (s.value / total) * 100;
        const el = (
          <circle key={s.label} cx="21" cy="21" r="15.9155" className={`slice s${i}`}
            strokeDasharray={`${Math.max(pct - 1.2, 0.4)} ${100 - Math.max(pct - 1.2, 0.4)}`} strokeDashoffset={25 - done} />
        );
        done += pct;
        return el;
      })}
      <text x="21" y="22.5" textAnchor="middle" className="centre">{centre}</text>
    </svg>
  );
}

// One column per label; the tallest is drawn in full colour.
export function Columns({ items }: { items: { label: string; value: number }[] }) {
  const w = 420, h = 190, base = 160, top = 26, max = Math.max(1, ...items.map((i) => i.value));
  const slot = w / items.length, best = items.findIndex((i) => i.value === max);
  return (
    <svg className="chart columns" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={items.map((i) => `${i.label} ${rs(i.value)}`).join(', ')}>
      <line x1={0} x2={w} y1={base} y2={base} className="grid" />
      {items.map((it, i) => {
        const bh = Math.max(2, ((base - top) * Math.max(it.value, 0)) / max), x = i * slot + slot * 0.2;
        return (
          <g key={it.label}>
            <rect x={x} y={base - bh} width={slot * 0.6} height={bh} rx={5} className={i === best ? 'best' : 'rest'} />
            {i === best && <text x={x + slot * 0.3} y={base - bh - 7} textAnchor="middle" className="value">{short(it.value)}</text>}
            <text x={x + slot * 0.3} y={base + 18} textAnchor="middle">{it.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
