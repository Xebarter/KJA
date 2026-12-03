import type { ReactNode } from "react";

export type MarksheetBarStat = { label: string; value: ReactNode };

/**
 * Header shared by the primary and nursery marksheet desks: kicker, title, sub-line,
 * four headline stats, a completion meter and the Close button.
 */
export function MarksheetBar({
  kicker,
  title,
  titleId,
  subtitle,
  stats,
  progress,
  status,
  onClose,
}: {
  kicker: string;
  title: string;
  titleId: string;
  subtitle: ReactNode;
  stats: MarksheetBarStat[];
  /** Share of marks or codes entered, 0 to 100. */
  progress?: { percent: number; label: string };
  status?: ReactNode;
  onClose: () => void;
}) {
  const percent = progress ? Math.max(0, Math.min(100, Math.round(progress.percent))) : 0;
  return (
    <header className="msh-bar">
      <div className="msh-bar-copy">
        <p>{kicker}</p>
        <h1 id={titleId}>{title}</h1>
        <p>{subtitle}</p>
        {progress ? (
          <div
            className="msh-meter"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={progress.label}
          >
            <span className="msh-meter-track">
              <span style={{ width: `${percent}%` }} />
            </span>
            <em>{percent}% entered</em>
          </div>
        ) : null}
      </div>
      <dl className="msh-bar-stats">
        {stats.map((stat) => (
          <div key={stat.label}>
            <dt>{stat.label}</dt>
            <dd>{stat.value}</dd>
          </div>
        ))}
      </dl>
      {status ? <div className="msh-bar-status">{status}</div> : null}
      <button type="button" className="msh-close" onClick={onClose}>
        <i className="fa-solid fa-xmark" aria-hidden="true" /> Close
      </button>
    </header>
  );
}
