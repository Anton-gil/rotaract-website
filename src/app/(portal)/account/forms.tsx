"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { changePasswordAction, saveNameAction, signOutOthersAction, type AccountState } from "./actions";
import { FormMessage, INPUT, LABEL } from "./form-bits";

const START: AccountState = {};

export function NameForm({ name, max }: { name: string; max: number }) {
  const [state, action] = useActionState(saveNameAction, START);
  return (
    <form action={action} className="space-y-3">
      <div>
        <label htmlFor="account-name" className={LABEL}>
          Your name
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="account-name"
            name="name"
            required
            maxLength={max}
            autoComplete="name"
            placeholder="Your full name"
            defaultValue={state.values?.name ?? name}
            className={INPUT}
          />
          <SubmitButton variant="secondary" busy="Saving…">
            Save
          </SubmitButton>
        </div>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

function PasswordField({ id, name, label, autoComplete }: { id: string; name: string; label: string; autoComplete: string }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input id={id} name={name} type="password" required autoComplete={autoComplete} maxLength={256} className={INPUT} />
    </div>
  );
}

/** The fields clear after every try, right or wrong. */
export function PasswordForm({ email, min }: { email: string; min: number }) {
  const [state, action] = useActionState(changePasswordAction, START);
  return (
    <form action={action} className="space-y-4">
      {/* Lets password managers file the new password under the right account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <PasswordField id="password-current" name="current" label="Current password" autoComplete="current-password" />
      <PasswordField id="password-new" name="new" label={`New password, at least ${min} characters`} autoComplete="new-password" />
      <PasswordField id="password-confirm" name="confirm" label="New password again" autoComplete="new-password" />
      <SubmitButton busy="Changing…">Change password</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function SignOutOthersForm() {
  const [state, action] = useActionState(signOutOthersAction, START);
  return (
    <form action={action} className="space-y-3">
      <SubmitButton variant="secondary" busy="Signing out…">
        Sign out on other devices
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
