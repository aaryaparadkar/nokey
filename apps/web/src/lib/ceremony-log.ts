import { useSyncExternalStore } from "react";

/**
 * The last few WebAuthn ceremonies in this tab, for the inspector. Held in
 * memory only: nothing is stored or sent. Challenges and signatures are
 * single-use, so they're harmless once the ceremony is over, but they still
 * leave with the tab.
 */
export type CeremonyKind = "registration" | "authentication";

export type Ceremony = {
  id: number;
  kind: CeremonyKind;
  label: string;
  startedAt: number;
  durationMs: number | null;
  /** Options JSON from the server, as passed to the browser. */
  options: Record<string, unknown> | null;
  /** Credential JSON from the browser, as sent to the server. */
  response: Record<string, unknown> | null;
  outcome:
    | { ok: true }
    | { ok: false; stage: "options" | "browser" | "server"; message: string }
    | null;
};

const MAX = 10;
let ceremonies: Ceremony[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

export function startCeremony(kind: CeremonyKind, label: string) {
  const c: Ceremony = {
    id: nextId++,
    kind,
    label,
    startedAt: Date.now(),
    durationMs: null,
    options: null,
    response: null,
    outcome: null,
  };
  ceremonies = [c, ...ceremonies].slice(0, MAX);
  emit();
  const update = (patch: Partial<Ceremony>) => {
    ceremonies = ceremonies.map((x) => (x.id === c.id ? { ...x, ...patch } : x));
    emit();
  };
  return {
    options: (options: unknown) => update({ options: options as Record<string, unknown> }),
    response: (response: unknown) => update({ response: response as Record<string, unknown> }),
    done: () => update({ outcome: { ok: true }, durationMs: Date.now() - c.startedAt }),
    fail: (stage: "options" | "browser" | "server", message: string) =>
      update({ outcome: { ok: false, stage, message }, durationMs: Date.now() - c.startedAt }),
    /** Autofill waits silently and is usually aborted: don't keep those. */
    discard: () => {
      ceremonies = ceremonies.filter((x) => x.id !== c.id);
      emit();
    },
  };
}

export function clearCeremonies() {
  ceremonies = [];
  emit();
}

export function useCeremonies() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => ceremonies,
  );
}
