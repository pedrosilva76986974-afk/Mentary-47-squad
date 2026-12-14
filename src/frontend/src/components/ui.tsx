import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon.js";

export function PageHeader({ title, description, eyebrow, actions }: { title: string; description?: string; eyebrow?: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <p className="page-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function StatCard({ label, value, hint, icon, tone = "default" }: { label: string; value: ReactNode; hint?: string; icon?: IconName; tone?: "default" | "success" | "warning" | "danger" }) {
  return (
    <div className={`stat-card stat-card--${tone}`}>
      <div className="stat-card__top">
        <span className="stat-card__label">{label}</span>
        {icon && <span className="stat-card__icon"><Icon name={icon} size={16} /></span>}
      </div>
      <strong className="stat-card__value">{value}</strong>
      {hint && <span className="stat-card__hint">{hint}</span>}
    </div>
  );
}

export function Panel({ title, description, actions, children, className = "" }: { title?: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      {(title || actions) && (
        <div className="panel__header">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({ icon = "info", title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon"><Icon name={icon} size={20} /></span>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "success" | "warning" | "danger" | "info" | "ai"; children: ReactNode }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton" role="status">
      <p className="sr-only">Carregando…</p>
      {Array.from({ length: lines }, (_, index) => <span key={index} aria-hidden="true" style={{ width: `${90 - index * 15}%` }} />)}
    </div>
  );
}

export function Alert({ tone = "info", title, children }: { tone?: "info" | "warning" | "danger" | "ai"; title?: string; children: ReactNode }) {
  return (
    <div className={`alert alert--${tone}`} role={tone === "danger" ? "alert" : "note"}>
      <Icon name={tone === "ai" ? "sparkle" : tone === "info" ? "info" : "gap"} size={18} />
      <div>
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export const percent = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

export function performanceTone(value: number): "success" | "warning" | "danger" {
  if (value >= 70) return "success";
  if (value >= 50) return "warning";
  return "danger";
}

/** Horizontal bars: readable on mobile and accessible as a list, no chart library needed. */
export function BarList({ items, empty = "Sem dados para exibir." }: { items: Array<{ id: string; label: string; value: number; detail?: string }>; empty?: string }) {
  if (!items.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="bar-list">
      {items.map((item) => (
        <li key={item.id}>
          <div className="bar-list__row">
            <span className="bar-list__label" title={item.label}>{item.label}</span>
            <span className="bar-list__value">{percent(item.value)}</span>
          </div>
          <div className="bar-list__track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.value)} aria-label={`${item.label}: ${percent(item.value)}`}>
            <span className={`bar-list__fill bar-list__fill--${performanceTone(item.value)}`} style={{ width: `${Math.max(0, Math.min(100, item.value))}%` }} />
          </div>
          {item.detail && <span className="bar-list__detail">{item.detail}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Simple SVG line chart for performance over time. */
export function TrendChart({ points }: { points: Array<{ label: string; value: number }> }) {
  if (points.length < 2) return <p className="muted">São necessárias ao menos duas aplicações para mostrar a evolução.</p>;
  const width = 560;
  const height = 180;
  const pad = { x: 32, y: 20 };
  const x = (index: number) => pad.x + (index * (width - pad.x * 2)) / (points.length - 1);
  const y = (value: number) => height - pad.y - (value / 100) * (height - pad.y * 2);
  const line = points.map((point, index) => `${index ? "L" : "M"}${x(index)},${y(point.value)}`).join(" ");
  return (
    <figure className="trend-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Evolução do desempenho: ${points.map((p) => `${p.label} ${percent(p.value)}`).join(", ")}`}>
        {[0, 50, 100].map((tick) => (
          <g key={tick}>
            <line x1={pad.x} x2={width - pad.x} y1={y(tick)} y2={y(tick)} className="trend-chart__grid" />
            <text x={pad.x - 8} y={y(tick) + 4} textAnchor="end" className="trend-chart__tick">{tick}</text>
          </g>
        ))}
        <path d={line} className="trend-chart__line" />
        {points.map((point, index) => (
          <g key={`${point.label}-${index}`}>
            <circle cx={x(index)} cy={y(point.value)} r={4} className="trend-chart__dot" />
            <title>{`${point.label}: ${percent(point.value)}`}</title>
          </g>
        ))}
      </svg>
      <figcaption className="trend-chart__labels">
        <span>{points[0]!.label}</span>
        <span>{points[points.length - 1]!.label}</span>
      </figcaption>
    </figure>
  );
}
