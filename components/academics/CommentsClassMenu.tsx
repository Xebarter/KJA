"use client";

import { useEffect, useId, useRef, useState } from "react";
import { classLabel, type ClassGroup } from "@/lib/academics";
import type { RollPupil } from "@/lib/academics-roll";

export type CommentsClassChoice = {
  code: string;
  stream: string;
  campus: string;
  blank: number;
  roll: number;
};

/** Arrange-style class/stream picker shared by the Primary and Nursery comments desks (mirrors MarksheetArrange). */
export function CommentsClassMenu({
  section,
  groups,
  selected,
  blanksByKey,
  onChange,
}: {
  section: "Primary" | "Nursery";
  groups: ClassGroup<RollPupil>[];
  selected: { code: string; stream: string; campus?: string } | null;
  blanksByKey: Record<string, number>;
  onChange: (next: { code: string; stream: string; campus: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const current = selected
    ? groups.find((group) => group.code === selected.code && group.stream === selected.stream && (!selected.campus || group.campus === selected.campus)) || null
    : null;
  const label = current ? classLabel(current.code, current.stream, current.campus) : "Choose class";
  const blank = current ? blanksByKey[`${current.campus}|${current.code}|${current.stream}`] || 0 : 0;

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
      const options = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? []);
      if (!options.length) return;
      event.preventDefault();
      const index = options.indexOf(document.activeElement as HTMLButtonElement);
      let next = index;
      if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % options.length;
      else if (event.key === "ArrowUp") next = index <= 0 ? options.length - 1 : index - 1;
      else if (event.key === "Home") next = 0;
      else next = options.length - 1;
      options[next]?.focus();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(code: string, stream: string, campus: string) {
    onChange({ code, stream, campus });
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <div className={`msh-arrange${open ? " is-open" : ""}`} ref={rootRef}>
      <span className="msh-arrange-kicker" id={`${listId}-label`}>
        Class
      </span>
      <button
        ref={buttonRef}
        type="button"
        className="msh-arrange-trigger is-sky"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={`${listId}-label`}
        title={label}
        onClick={() => setOpen((currentOpen) => !currentOpen)}
      >
        <span className="msh-arrange-ico is-sky" aria-hidden="true">
          <i className="fa-solid fa-chalkboard-user" />
        </span>
        <strong>{label}</strong>
        <i className={`fa-solid fa-chevron-${open ? "up" : "down"}`} aria-hidden="true" />
      </button>
      {open ? (
        <div className="msh-arrange-menu" role="listbox" id={listId} aria-label={`${section} classes`} ref={menuRef}>
          <section className="msh-arrange-section is-sky" aria-label={section}>
            <header>
              <span className="msh-arrange-chip is-sky">{section}</span>
              <em>{blank ? `${blank} blank in view` : "Streams"}</em>
            </header>
            <ul>
              {groups.map((group) => {
                const on = selected?.code === group.code && selected.stream === group.stream && selected.campus === group.campus;
                const gaps = blanksByKey[`${group.campus}|${group.code}|${group.stream}`] || 0;
                return (
                  <li key={`${group.code}|${group.stream}|${group.campus}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={on}
                      className={`${on ? "is-on" : ""} is-sky`}
                      onClick={() => pick(group.code, group.stream, group.campus)}
                    >
                      <span className="msh-arrange-ico is-sky" aria-hidden="true">
                        <i className="fa-solid fa-users" />
                      </span>
                      <span>
                        {classLabel(group.code, group.stream, group.campus)}
                        <small className="ncm-arrange-meta">
                          {gaps
                            ? `${gaps.toLocaleString("en-GB")} blank`
                            : `${group.pupils.length.toLocaleString("en-GB")} on roll`}
                        </small>
                      </span>
                      {on ? <i className="fa-solid fa-check" aria-hidden="true" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      ) : null}
    </div>
  );
}
