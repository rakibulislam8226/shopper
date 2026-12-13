import { type DailyPoint } from '@api/reports';
import { formatCurrency, formatDate, formatDateWith, formatNumber } from '@lib/format';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { intlLocale } from '@/i18n';

const HEIGHT = 220;
const MARGIN = { top: 12, right: 8, bottom: 26, left: 56 };
const GAP = 2;
const RADIUS = 4;
const TICKS = 4;

/** A round step so axis labels read 0 / 500 / 1,000 rather than 0 / 437 / 874. */
function niceStep(max: number): number {
  const raw = max / TICKS;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return nice * magnitude;
}

/** A bar with only its data end rounded, anchored flat on the baseline. */
function barPath(x: number, y: number, width: number, height: number): string {
  const r = Math.min(RADIUS, width / 2, height);
  const base = y + height;
  return [
    `M${x},${base}`,
    `V${y + r}`,
    `Q${x},${y} ${x + r},${y}`,
    `H${x + width - r}`,
    `Q${x + width},${y} ${x + width},${y + r}`,
    `V${base}`,
    'Z',
  ].join(' ');
}

const axisNumber = (value: number) =>
  new Intl.NumberFormat(intlLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(
    value,
  );

/**
 * Single-series bar chart of net sales per day. One series, so no legend;
 * a per-bar tooltip carries the exact figures and a visually hidden table
 * gives screen readers the same data.
 */
export function DailySalesChart({ points }: { points: DailyPoint[] }) {
  const { t } = useTranslation('overview');
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const values = points.map((point) => Number(point.net_amount));
  const max = Math.max(...values, 0);
  const step = max > 0 ? niceStep(max) : 1;
  const top = step * TICKS;

  const plotWidth = Math.max(width - MARGIN.left - MARGIN.right, 0);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const slot = points.length > 0 ? plotWidth / points.length : 0;
  const barWidth = Math.max(Math.min(slot - GAP, 40), 1);
  const y = (value: number) => MARGIN.top + plotHeight - (Math.max(value, 0) / top) * plotHeight;

  // Label first, last and a few between — never every day on a 30-day chart.
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  const hoveredPoint = hovered !== null ? points[hovered] : undefined;

  return (
    <div ref={containerRef} className="relative">
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={t('dailyNetSales')}>
          {Array.from({ length: TICKS + 1 }, (_, index) => {
            const value = step * index;
            const lineY = y(value);
            return (
              <g key={index}>
                <line
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={lineY}
                  y2={lineY}
                  className={index === 0 ? 'stroke-edge-strong' : 'stroke-edge'}
                  strokeWidth={1}
                />
                <text
                  x={MARGIN.left - 8}
                  y={lineY}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-text-faint text-[11px]"
                >
                  ৳{axisNumber(value)}
                </text>
              </g>
            );
          })}

          {points.map((point, index) => {
            const value = values[index] ?? 0;
            const x = MARGIN.left + index * slot + (slot - barWidth) / 2;
            const barTop = y(value);
            const barHeight = MARGIN.top + plotHeight - barTop;
            const showLabel =
              index === 0 || index === points.length - 1 || index % labelEvery === 0;
            return (
              <g key={point.date}>
                {barHeight > 0 && (
                  <path
                    d={barPath(x, barTop, barWidth, barHeight)}
                    className="fill-chart-1"
                    opacity={hovered === null || hovered === index ? 1 : 0.55}
                  />
                )}
                {showLabel && (
                  <text
                    x={MARGIN.left + index * slot + slot / 2}
                    y={HEIGHT - 8}
                    textAnchor="middle"
                    className="fill-text-faint text-[11px]"
                  >
                    {formatDateWith(new Date(`${point.date}T00:00:00`), {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </text>
                )}
                {/* Hit target: the whole column, taller and wider than the bar. */}
                <rect
                  x={MARGIN.left + index * slot}
                  y={MARGIN.top}
                  width={slot}
                  height={plotHeight}
                  fill="transparent"
                  onMouseEnter={() => setHovered(index)}
                  onMouseLeave={() => setHovered(null)}
                />
              </g>
            );
          })}
        </svg>
      )}

      {hoveredPoint && hovered !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-edge-strong bg-elevated px-3 py-2 text-xs shadow-lg"
          style={{
            left: Math.min(
              Math.max(MARGIN.left + hovered * slot + slot / 2, 70),
              Math.max(width - 70, 70),
            ),
            top: 0,
          }}
        >
          <p className="font-medium text-text-primary">{formatDate(hoveredPoint.date)}</p>
          <p className="text-text-secondary">
            {t('chart.net', { amount: formatCurrency(hoveredPoint.net_amount) })}
          </p>
          <p className="text-text-muted">
            {t('chart.salesCount', { count: hoveredPoint.sales_count })}
          </p>
        </div>
      )}

      <table className="sr-only">
        <caption>{t('dailyNetSales')}</caption>
        <thead>
          <tr>
            <th>{t('common:date')}</th>
            <th>{t('metrics.netSales')}</th>
            <th>{t('metrics.sales')}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.date}>
              <td>{formatDate(point.date)}</td>
              <td>{formatCurrency(point.net_amount)}</td>
              <td>{formatNumber(point.sales_count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
