import { useEffect, useRef, useState } from 'react';
import { formatDate } from '../../lib/dates';
import { formatScore, seriesChange, yDomain, type Series } from '../../lib/progress';

const H = 168;
const PAD = { top: 14, right: 44, bottom: 26, left: 34 };
const DAY = 86_400_000;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => { if (e) setWidth(Math.max(240, Math.round(e.contentRect.width))); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** One measure over time: a single line, one hue, the latest value labelled, a crosshair and tooltip on hover or touch. */
export function ProgressChart({ series }: { series: Series }) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pts = series.points;
  const dom = yDomain(series);
  const t = pts.map((p) => Date.parse(p.date));
  const t0 = Math.min(...t);
  const t1 = Math.max(...t);
  const span = Math.max(t1 - t0, DAY);
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (ms: number) => PAD.left + (pts.length === 1 ? plotW / 2 : ((ms - t0) / span) * plotW);
  const y = (v: number) => PAD.top + plotH - ((v - dom.min) / (dom.max - dom.min || 1)) * plotH;
  const xy = pts.map((p, i) => ({ x: x(t[i]!), y: y(p.value), p }));
  const path = xy.map((c, i) => `${i ? 'L' : 'M'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const last = xy[xy.length - 1]!;
  const first = pts[0]!;
  const change = seriesChange(series);
  const dateTicks = pts.length === 1 ? [first.date] : [first.date, last.p.date];

  const pick = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const mx = ((clientX - r.left) / r.width) * width;
    let best = 0;
    xy.forEach((c, i) => { if (Math.abs(c.x - mx) < Math.abs(xy[best]!.x - mx)) best = i; });
    setHover(best);
  };
  const h = hover !== null ? xy[hover] ?? null : null;

  return (
    <figure className="chart" ref={wrapRef}>
      <figcaption className="chart-head">
        <strong>{series.title}</strong>
        <span className="muted small">
          {change ? change.text : `${formatScore(first.value, series.unit)} on ${formatDate(first.date)}`}
          {series.better ? ` · ${series.better} is better` : ''}
        </span>
      </figcaption>
      <div className="chart-plot">
        <svg
          width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img"
          aria-label={`${series.title}: ${change ? change.text : formatScore(first.value, series.unit)}`}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
          onPointerLeave={() => setHover(null)}
        >
          {dom.ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="chart-grid" />
              <text x={PAD.left - 6} y={y(v)} className="chart-axis" textAnchor="end" dominantBaseline="middle">{v}</text>
            </g>
          ))}
          {dateTicks.map((d, i) => (
            <text key={d + i} x={x(Date.parse(d))} y={H - 6} className="chart-axis"
              textAnchor={pts.length === 1 ? 'middle' : i === 0 ? 'start' : 'end'}>{formatDate(d).replace(/ \d{4}$/, '')}</text>
          ))}
          {h ? <line x1={h.x} x2={h.x} y1={PAD.top} y2={PAD.top + plotH} className="chart-crosshair" /> : null}
          {pts.length > 1 ? <path d={path} className="chart-line" /> : null}
          {xy.map((c, i) => (
            <circle key={c.p.id} cx={c.x} cy={c.y} r={hover === i ? 6 : 4.5} className="chart-dot" />
          ))}
          <text x={last.x + 9} y={last.y} className="chart-value" dominantBaseline="middle">{formatScore(last.p.value, series.unit)}</text>
        </svg>
        {h ? (
          <div className="chart-tip" style={{ left: Math.min(Math.max(h.x, 70), width - 70), top: Math.max(h.y - 12, 0) }} role="status">
            <strong>{formatScore(h.p.value, series.unit)}</strong>
            <span>{formatDate(h.p.date)}</span>
          </div>
        ) : null}
      </div>
    </figure>
  );
}
