"use client";

import { useActionState, useId, useState } from "react";
import { BUTTON_BASE, BUTTON_STYLES, DocMark } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage, INPUT, LABEL, Select, type FormState } from "../../account/form-bits";
import { NOTE_MAX, TASK_MAX, type PersonOption } from "../event-fields";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

const START: FormState = {};
const SMALL_BUTTON = `${BUTTON_BASE} ${BUTTON_STYLES.secondary} px-4 py-2`;
const TEXTAREA = INPUT.replace("rounded-full", "rounded-2xl");

/**
 * "Assign": who owes one document and by when, and (for documents the event
 * would normally need) "not needed". Empty fields mean the defaults.
 */
export function DocPlanForm({
  action,
  label,
  people,
  assigneeId,
  due,
  defaultOwners,
  defaultDue,
  notNeeded,
  canMarkNotNeeded,
}: {
  action: Action;
  /** "report", "poster", … */
  label: string;
  people: readonly PersonOption[];
  assigneeId: number | null;
  /** The due date set by hand, or "". */
  due: string;
  /** "the chairpersons (Asha, Ravi)", "the Treasurer (Vibin)" or "nobody yet". */
  defaultOwners: string;
  /** "18 Oct", or null when the event has no date. */
  defaultDue: string | null;
  notNeeded: boolean;
  canMarkNotNeeded: boolean;
}) {
  const [state, formAction] = useActionState(action, START);
  const id = useId();
  return (
    <details className="group/plan">
      <summary className={`${SMALL_BUTTON} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
        <span className="group-open/plan:hidden">Assign</span>
        <span className="hidden group-open/plan:inline">Close</span>
      </summary>
      {/* Keyed by what's saved: React resets a form after its action, and a select
          would otherwise go back to the choice it was first drawn with. */}
      <form
        key={`${assigneeId ?? ""}|${due}|${notNeeded}`}
        action={formAction}
        className="mt-3 space-y-4 rounded-2xl border border-edge p-4"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${id}-who`} className={LABEL}>
              Who owes it
            </label>
            <Select id={`${id}-who`} name="assignee" defaultValue={assigneeId ?? ""}>
              <option value="">Default: {defaultOwners}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0">
            <label htmlFor={`${id}-due`} className={LABEL}>
              Due
            </label>
            <input id={`${id}-due`} name="due" type="date" defaultValue={due} className={INPUT} />
            <p className="mt-1.5 px-1 text-xs text-fg-faint">
              {defaultDue ? `Leave empty for ${defaultDue}, from the event date.` : "Leave empty to count from the event date, once it's set."}
            </p>
          </div>
        </div>
        {canMarkNotNeeded && (
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-fg-muted">
            <input type="checkbox" name="notNeeded" defaultChecked={notNeeded} className="size-4 accent-[var(--color-gold-400)]" />
            This event doesn&rsquo;t need {label === "report" || label === "poster" ? "a" : "any"} {label}
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variant="secondary" busy="Saving…">
            Save
          </SubmitButton>
          <FormMessage state={state} />
        </div>
      </form>
    </details>
  );
}

/** Approve, or ask for changes with a note. `canApprove` is false when the document is already approved. */
export function ReviewControls({ action, canApprove }: { action: Action; canApprove: boolean }) {
  const [state, formAction] = useActionState(action, START);
  const [asking, setAsking] = useState(false);
  // Close the note once the action has answered.
  const [answered, setAnswered] = useState(state);
  if (state !== answered) {
    setAnswered(state);
    if (state.ok) setAsking(false);
  }
  const id = useId();

  return (
    <div className="space-y-3">
      {asking ? (
        <form action={formAction} className="space-y-3 rounded-2xl border border-edge p-4">
          <input type="hidden" name="decision" value="changes" />
          <div>
            <label htmlFor={`${id}-note`} className={LABEL}>
              What needs to change?
            </label>
            <textarea id={`${id}-note`} name="note" required rows={2} maxLength={NOTE_MAX} autoFocus className={TEXTAREA} />
          </div>
          <div className="flex flex-wrap gap-2">
            <SubmitButton variant="danger" busy="Sending…">
              Send back
            </SubmitButton>
            <button type="button" onClick={() => setAsking(false)} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {canApprove && (
            <form action={formAction}>
              <input type="hidden" name="decision" value="approved" />
              <SubmitButton busy="Approving…">Approve</SubmitButton>
            </form>
          )}
          <button type="button" onClick={() => setAsking(true)} className={SMALL_BUTTON}>
            Ask for changes
          </button>
        </div>
      )}
      <FormMessage state={state} />
    </div>
  );
}

/** The round mark in front of a task: press it to tick the task off, or to open it again. */
export function TaskToggle({ action, id, done, late, title }: { action: Action; id: number; done: boolean; late: boolean; title: string }) {
  const [state, formAction] = useActionState(action, START);
  return (
    <form action={formAction} className="shrink-0">
      <input type="hidden" name="intent" value={done ? "reopen" : "done"} />
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        aria-label={done ? `Mark “${title}” as not done` : `Mark “${title}” as done`}
        title={state.error ?? (done ? "Done. Press to open it again." : "Press when it's done")}
        className="grid size-10 place-items-center rounded-full transition-colors hover:bg-surface-2"
      >
        <TaskMark done={done} late={late} />
      </button>
    </form>
  );
}

/** Done: a gold tick. Open: a faint ring, or a flame ring when late. */
export function TaskMark({ done, late }: { done: boolean; late: boolean }) {
  if (done) return <DocMark state="filed" size="md" />;
  if (late) return <DocMark state="missing" size="md" />;
  return <span aria-hidden className="block size-5 rounded-full border-[1.5px] border-fg-faint" />;
}

export function TaskRemove({ action, id, title }: { action: Action; id: number; title: string }) {
  const [, formAction] = useActionState(action, START);
  return (
    <form action={formAction} className="shrink-0">
      <input type="hidden" name="intent" value="remove" />
      <input type="hidden" name="id" value={id} />
      <button type="submit" aria-label={`Remove “${title}”`} className="rounded-full px-3 py-1.5 text-xs font-medium text-fg-faint transition-colors hover:bg-surface-2 hover:text-flame-400">
        Remove
      </button>
    </form>
  );
}

export function AddTaskForm({ action, people }: { action: Action; people: readonly PersonOption[] }) {
  const [state, formAction] = useActionState(action, START);
  const id = useId();
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="intent" value="add" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_12rem_10.5rem_auto] md:items-end">
        <div className="min-w-0">
          <label htmlFor={`${id}-title`} className={LABEL}>
            New task
          </label>
          <input
            id={`${id}-title`}
            name="title"
            required
            maxLength={TASK_MAX}
            autoComplete="off"
            placeholder="Book the seminar hall"
            className={INPUT}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-who`} className={LABEL}>
            For
          </label>
          <Select id={`${id}-who`} name="assignee" defaultValue="">
            <option value="">Nobody yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-due`} className={LABEL}>
            Due
          </label>
          <input id={`${id}-due`} name="due" type="date" className={INPUT} />
        </div>
        <SubmitButton variant="secondary" busy="Adding…">
          Add
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
