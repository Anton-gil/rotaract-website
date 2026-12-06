"use client";

import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { BUTTON_BASE, BUTTON_STYLES, TEXT_LINK } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import type { Role } from "@/lib/roles";
import { DANGER_BUTTON, FormMessage, INPUT, LABEL, Select } from "../account/form-bits";
import { addPersonAction, managePersonAction, type PeopleState } from "./actions";

const START: PeopleState = {};
const POSITION_MAX = 80;

/** Role keys and labels, in order, passed down from the server. */
export type RoleOption = { key: Role; label: string };

export function AddPersonForm({ domain, roles }: { domain: string; roles: readonly RoleOption[] }) {
  const [state, action] = useActionState(addPersonAction, START);
  const id = useId();
  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor={`${id}-email`} className={LABEL}>
          College e-mail
        </label>
        <input
          id={`${id}-email`}
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="off"
          spellCheck={false}
          placeholder={`name@${domain}`}
          defaultValue={state.values?.email ?? ""}
          className={INPUT}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={`${id}-role`} className={LABEL}>
            Role
          </label>
          <Select id={`${id}-role`} name="role" required defaultValue={state.values?.role ?? "ob"}>
            {roles.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-position`} className={LABEL}>
            Position <span className="font-normal text-fg-faint">(optional)</span>
          </label>
          <input
            id={`${id}-position`}
            name="position"
            maxLength={POSITION_MAX}
            placeholder="Director – Club Service"
            defaultValue={state.values?.position ?? ""}
            className={INPUT}
          />
        </div>
      </div>
      <SubmitButton busy="Adding…">Add person</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

type Confirming = "reset" | "remove" | null;

/**
 * Role, position, password reset and remove/restore for one person. Reset
 * and remove ask once more before they run. The signed-in person, and an
 * admin set in ADMIN_EMAILS, can only have their position changed here.
 */
export function PersonControls({
  id,
  name,
  role,
  position,
  active,
  self,
  pinned = false,
  hasPassword = true,
  roles,
}: {
  id: number;
  name: string;
  role: Role;
  position: string | null;
  active: boolean;
  self: boolean;
  pinned?: boolean;
  /** False until they choose one: there is nothing to reset yet. */
  hasPassword?: boolean;
  roles: readonly RoleOption[];
}) {
  const fixedRole = self || pinned;
  const [state, action] = useActionState(managePersonAction, START);
  const [confirming, setConfirming] = useState<Confirming>(null);
  // Close the confirm step once its action has answered.
  const [answered, setAnswered] = useState(state);
  if (state !== answered) {
    setAnswered(state);
    setConfirming(null);
  }
  const fieldId = useId();
  const hidden = (intent: string) => (
    <>
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="id" value={id} />
    </>
  );

  if (!active) {
    return (
      <div className="space-y-3">
        <form action={action}>
          {hidden("restore")}
          <SubmitButton variant="secondary" busy="Restoring…">
            Restore
          </SubmitButton>
        </form>
        <FormMessage state={state} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <form action={action} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {hidden("save")}
        <label htmlFor={`${fieldId}-role`} className="sr-only">
          Role for {name}
        </label>
        {fixedRole && <input type="hidden" name="role" value={role} />}
        <Select
          id={`${fieldId}-role`}
          name={fixedRole ? undefined : "role"}
          disabled={fixedRole}
          title={self ? "You can't change your own role" : pinned ? "Set in the hosting settings (ADMIN_EMAILS)" : undefined}
          defaultValue={state.values?.role ?? role}
          className="sm:w-48 sm:shrink-0"
        >
          {roles.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </Select>
        <label htmlFor={`${fieldId}-position`} className="sr-only">
          Position for {name}
        </label>
        <input
          id={`${fieldId}-position`}
          name="position"
          maxLength={POSITION_MAX}
          placeholder="Position (optional)"
          defaultValue={state.values?.position ?? position ?? ""}
          className={`${INPUT} sm:flex-1`}
        />
        <SubmitButton variant="secondary" busy="Saving…">
          Save
        </SubmitButton>
      </form>

      {self ? (
        <p className="text-xs leading-relaxed text-fg-faint">
          You can&rsquo;t change your own role or remove yourself. Change your password on your{" "}
          <Link href="/account" className={TEXT_LINK}>
            Account
          </Link>{" "}
          page.
        </p>
      ) : pinned ? (
        <p className="text-xs leading-relaxed text-fg-faint">
          System admin set in the hosting settings (ADMIN_EMAILS), so the role, password and access can&rsquo;t be changed here.
        </p>
      ) : confirming === "reset" ? (
        <form action={action} className="flex flex-wrap items-center gap-2">
          {hidden("reset")}
          <p className="w-full text-sm text-fg-muted">
            Clear {name}&rsquo;s password? They&rsquo;ll be signed out, then sign in with Google and choose a new one.
          </p>
          <SubmitButton variant="danger" busy="Resetting…">
            Confirm reset
          </SubmitButton>
          <button type="button" autoFocus onClick={() => setConfirming(null)} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
            Cancel
          </button>
        </form>
      ) : confirming === "remove" ? (
        <form action={action} className="flex flex-wrap items-center gap-2">
          {hidden("remove")}
          <p className="w-full text-sm text-fg-muted">
            Remove {name}? They won&rsquo;t be able to sign in. You can restore them later.
          </p>
          <SubmitButton variant="danger" busy="Removing…">
            Confirm remove
          </SubmitButton>
          <button type="button" autoFocus onClick={() => setConfirming(null)} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {hasPassword && (
            <button type="button" onClick={() => setConfirming("reset")} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
              Reset password
            </button>
          )}
          <button type="button" onClick={() => setConfirming("remove")} className={`${BUTTON_BASE} ${DANGER_BUTTON}`}>
            Remove
          </button>
        </div>
      )}

      <FormMessage state={state} />
    </div>
  );
}
