// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

export interface RuntimeStatusProps {
  detail: string;
  label: string;
  tone: "blocked" | "loading" | "ready";
}

export function RuntimeStatus({ detail, label, tone }: RuntimeStatusProps) {
  return (
    <section className="runtime-status" data-tone={tone} aria-live="polite">
      <span className={`runtime-indicator runtime-indicator--${tone}`} />
      <div>
        <p className="runtime-label">{label}</p>
        <p className="runtime-detail">{detail}</p>
      </div>
    </section>
  );
}

export interface ProgressBarProps {
  /** 0–1. A ratio outside that range is clamped rather than rendered as-is. */
  ratio: number;
  label: string;
}

/**
 * A determinate progress bar for a download or a load whose size is already known.
 *
 * There is no indeterminate variant here: a caller with nothing to report a ratio for has
 * nothing honest to show in this shape, and should render a `RuntimeStatus` instead.
 */
export function ProgressBar({ ratio, label }: ProgressBarProps) {
  const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);

  return (
    <div className="progress-bar">
      <div
        className="progress-bar__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="progress-bar__fill" style={{ width: `${percent}%` }} />
      </div>
      <p className="progress-bar__label">
        {label} — {percent}%
      </p>
    </div>
  );
}

export function PairwiseBoundary() {
  return (
    <figure className="pairwise-boundary">
      <div className="bond-node bond-node--zero">
        <span className="bond-index">0</span>
        <span className="bond-label">Bond</span>
      </div>
      <div className="boundary-line" aria-hidden="true">
        <span className="boundary-pulse" />
      </div>
      <div className="boundary-language">
        <span>intent</span>
        <span>reciprocal action</span>
        <strong>shared history</strong>
      </div>
      <div className="bond-node bond-node--one">
        <span className="bond-index">1</span>
        <span className="bond-label">Bond</span>
      </div>
      <figcaption>
        Bilateral truth begins only after the reciprocal action required by the
        interaction contract.
      </figcaption>
    </figure>
  );
}
