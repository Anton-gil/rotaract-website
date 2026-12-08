"use client";

import Link from "next/link";
import { useActionState, useId, useState, type ReactNode } from "react";
import { AVENUES, SDGS } from "@/config/club";
import { BUTTON_BASE, BUTTON_STYLES, Card, DocMark, SdgMark } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { DANGER_BUTTON, FormMessage, INPUT, LABEL, Select } from "../account/form-bits";
import {
  CHAIR_SEATS,
  NAME_MAX,
  TAGLINE_MAX,
  VENUE_MAX,
  type EventFormState,
  type EventFormValues,
  type PersonOption,
} from "./event-fields";

type Action = (prev: EventFormState, formData: FormData) => Promise<EventFormState>;

const START: EventFormState = {};
const SEAT_LABELS = ["Chairperson", "Co-chair", "Co-chair"];

/** The form for adding an event or editing one. On success the action goes to the event's page. */
export function EventForm({
  action,
  initial,
  people,
  submit,
  busy,
  cancelHref,
}: {
  action: Action;
  initial: EventFormValues;
  people: readonly PersonOption[];
  submit: string;
  busy: string;
  cancelHref: string;
}) {
  const [state, formAction] = useActionState(action, START);
  const v = state.values ?? initial;
  const id = useId();
  const field = (name: string) => `${id}-${name}`;

  return (
    <form action={formAction} className="space-y-6">
      <FormCard title="The event">
        <div>
          <label htmlFor={field("name")} className={LABEL}>
            Name
          </label>
          <input
            id={field("name")}
            name="name"
            required
            minLength={2}
            maxLength={NAME_MAX}
            autoComplete="off"
            placeholder="Clean Waves"
            defaultValue={v.name}
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor={field("tagline")} className={LABEL}>
            Short description <Optional />
          </label>
          <input
            id={field("tagline")}
            name="tagline"
            maxLength={TAGLINE_MAX}
            autoComplete="off"
            placeholder="Beach clean-up drive"
            defaultValue={v.tagline}
            className={INPUT}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
          <div className="min-w-0">
            <label htmlFor={field("number")} className={LABEL}>
              Event no. <Optional />
            </label>
            <input
              id={field("number")}
              name="number"
              inputMode="numeric"
              pattern="[0-9]{1,3}"
              maxLength={3}
              autoComplete="off"
              defaultValue={v.number}
              className={`${INPUT} tabular`}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor={field("avenue")} className={LABEL}>
              Avenue <Optional />
            </label>
            <Select id={field("avenue")} name="avenue" defaultValue={v.avenue}>
              <option value="">Not set</option>
              {AVENUES.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={field("date")} className={LABEL}>
              Date <Optional />
            </label>
            <input id={field("date")} name="date" type="date" defaultValue={v.date} className={INPUT} />
          </div>
          <div className="min-w-0">
            <label htmlFor={field("time")} className={LABEL}>
              Time <Optional />
            </label>
            <input id={field("time")} name="time" type="time" defaultValue={v.time} className={INPUT} />
          </div>
        </div>
        <div>
          <label htmlFor={field("venue")} className={LABEL}>
            Venue <Optional />
          </label>
          <input
            id={field("venue")}
            name="venue"
            maxLength={VENUE_MAX}
            autoComplete="off"
            placeholder="LICET seminar hall"
            defaultValue={v.venue}
            className={INPUT}
          />
        </div>
        <p className="text-xs leading-relaxed text-fg-faint">
          With a date, each document gets a due date: the poster 3 days before, photos the day after, attendance and
          feedback 2 days after, the report 3 days after and bills a week after.
        </p>
      </FormCard>

      <FormCard
        title="Chairpersons"
        note="They owe the event's documents unless someone else is given one, and can edit this event."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: CHAIR_SEATS }, (_, seat) => (
            <div key={seat} className="min-w-0">
              <label htmlFor={field(`chair${seat}`)} className={LABEL}>
                {SEAT_LABELS[seat]} <Optional />
              </label>
              <Select id={field(`chair${seat}`)} name={`chair${seat}`} defaultValue={v.chairs[seat] ?? ""}>
                <option value="">Nobody</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          ))}
        </div>
      </FormCard>

      <FormCard title="Sustainable Development Goals" note="Pick the goals the event works towards. The report's cover shows them.">
        <fieldset>
          <legend className="sr-only">Sustainable Development Goals</legend>
          <ul className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:grid-cols-3">
            {SDGS.map((g) => (
              <li key={g.n} className="min-w-0">
                <label className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-edge bg-surface-2/40 p-2 pr-3 transition-colors hover:border-edge-strong has-[:checked]:border-gold-400 has-[:checked]:bg-surface-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold-400">
                  <input type="checkbox" name="sdg" value={g.n} defaultChecked={v.sdgs.includes(g.n)} className="sr-only" />
                  <span className="opacity-45 grayscale transition group-has-[:checked]:opacity-100 group-has-[:checked]:grayscale-0">
                    <SdgMark n={g.n} size="sm" />
                  </span>
                  <span className="min-w-0 flex-1 text-xs leading-snug text-fg-muted group-has-[:checked]:text-fg">{g.name}</span>
                  <span className="invisible group-has-[:checked]:visible">
                    <DocMark state="filed" size="sm" />
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      </FormCard>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton busy={busy}>{submit}</SubmitButton>
        <Link href={cancelHref} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
          Cancel
        </Link>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

function FormCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-display text-2xl font-bold uppercase leading-none text-fg">{title}</h2>
      {note && <p className="mt-1.5 text-sm text-fg-muted">{note}</p>}
      <div className="mt-5 space-y-4">{children}</div>
    </Card>
  );
}

function Optional() {
  return <span className="font-normal text-fg-faint">(optional)</span>;
}

/** "Remove this event", asking once more. Only offered for events with no Drive folders. */
export function RemoveEvent({ action, name }: { action: Action; name: string }) {
  const [state, formAction] = useActionState(action, START);
  const [confirming, setConfirming] = useState(false);
  return (
    <Card className="mt-10 p-5 sm:p-6">
      <h2 className="text-base font-semibold text-fg">Remove this event</h2>
      <p className="mt-1 text-sm text-fg-muted">
        For an event added by mistake. It has no folders on Drive, so no files are affected.
      </p>
      <div className="mt-4">
        {confirming ? (
          <form action={formAction} className="flex flex-wrap items-center gap-2">
            <p className="w-full text-sm text-fg-muted">
              Remove {name}, with its plans and tasks? This can&rsquo;t be undone.
            </p>
            <SubmitButton variant="danger" busy="Removing…">
              Confirm remove
            </SubmitButton>
            <button
              type="button"
              autoFocus
              onClick={() => setConfirming(false)}
              className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}
            >
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className={`${BUTTON_BASE} ${DANGER_BUTTON}`}>
            Remove event
          </button>
        )}
      </div>
      <FormMessage state={state} className="mt-3" />
    </Card>
  );
}
