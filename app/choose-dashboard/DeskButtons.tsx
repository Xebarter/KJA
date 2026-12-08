"use client";

import { useState } from "react";

export type DeskOption = {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: string;
};

/**
 * Single-click desk openers. Avoids hover/active transforms that can
 * cancel the first click (mousedown target ≠ mouseup target).
 */
export function DeskButtons({ desks }: { desks: DeskOption[] }) {
  const [going, setGoing] = useState<string | null>(null);

  return (
    <ul className="cd-list" aria-label="Available desks">
      {desks.map((desk, index) => (
        <li key={desk.id} style={{ ["--i" as string]: index }}>
          <a
            href={desk.href}
            className={`cd-btn is-${desk.id}${going === desk.id ? " is-going" : ""}${going && going !== desk.id ? " is-dim" : ""}`}
            aria-busy={going === desk.id || undefined}
            onClick={(event) => {
              if (going) {
                event.preventDefault();
                return;
              }
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                return;
              }
              event.preventDefault();
              setGoing(desk.id);
              window.location.assign(desk.href);
            }}
          >
            <span className="cd-btn-icon" aria-hidden="true">
              <i className={`fa-solid ${desk.icon}`} />
            </span>
            <span className="cd-btn-copy">
              <span className="cd-btn-label">{desk.label}</span>
              <span className="cd-btn-note">{desk.description}</span>
            </span>
            <span className="cd-btn-go" aria-hidden="true">
              {going === desk.id ? (
                <i className="fa-solid fa-circle-notch fa-spin" />
              ) : (
                <i className="fa-solid fa-arrow-right" />
              )}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
