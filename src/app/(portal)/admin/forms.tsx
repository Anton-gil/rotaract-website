"use client";

import { useActionState, useState } from "react";
import { BUTTON_BASE, BUTTON_STYLES } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { DANGER_BUTTON, FormMessage } from "../account/form-bits";
import { signOutEveryoneAction, unlockAction, type AdminState } from "./actions";

const START: AdminState = {};

export function UnlockForm({ email, name }: { email: string; name: string }) {
  const [state, action] = useActionState(unlockAction, START);
  return (
    <form action={action} className="flex shrink-0 flex-col items-end gap-2">
      <input type="hidden" name="email" value={email} />
      <SubmitButton variant="secondary" busy="Unlocking…">
        Unlock<span className="sr-only"> {name}</span>
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

/** Asks once more before it runs. */
export function SignOutEveryoneForm() {
  const [state, action] = useActionState(signOutEveryoneAction, START);
  const [confirming, setConfirming] = useState(false);
  // Close the confirm step once the action has answered.
  const [answered, setAnswered] = useState(state);
  if (state !== answered) {
    setAnswered(state);
    setConfirming(false);
  }

  return (
    <div className="space-y-3">
      {confirming ? (
        <form action={action} className="flex flex-wrap items-center gap-2">
          <p className="w-full text-sm text-fg-muted">
            Sign out everyone on every phone and computer? You stay signed in here. Anyone in the middle of an upload loses it.
          </p>
          <SubmitButton variant="danger" busy="Signing everyone out…">
            Confirm, sign everyone out
          </SubmitButton>
          <button type="button" autoFocus onClick={() => setConfirming(false)} className={`${BUTTON_BASE} ${BUTTON_STYLES.secondary}`}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={`${BUTTON_BASE} ${DANGER_BUTTON}`}>
          Sign out everyone
        </button>
      )}
      <FormMessage state={state} />
    </div>
  );
}
