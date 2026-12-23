import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Fragment, Suspense, type ReactNode } from "react";
import { RefreshCw, Unplug } from "lucide-react";
import { disconnectAction, saveFolderAction, syncAction } from "@/app/actions";
import { CLUB } from "@/config/club";
import { requireUser } from "@/lib/auth";
import { getStatus, type ConnectionStatus } from "@/lib/drive";
import { can } from "@/lib/roles";
import { readSetupNote, SETUP_NOTE_COOKIE } from "@/lib/setup-note";
import { formatNumber, timeAgo } from "@/lib/format";
import { BUTTON_STYLES, Card, DocMark, PageHeader, Section, cardClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Setup" };

export default function SetupPage(props: PageProps<"/setup">) {
  return (
    <>
      <PageHeader
        title="Setup"
        description="Connect the club Drive in four steps. The portal can add files into the right folders; it never edits, moves or deletes anything in the Drive."
      />
      <Suspense fallback={<SetupSkeleton />}>
        <Setup searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

const ERRORS: Record<string, string> = {
  folder: "That doesn't look like a Drive folder link. Copy it from the address bar while the folder is open.",
  config: "The Google client isn't configured yet. Finish step 1 first.",
  state: "The sign-in took too long or came from another tab. Try connecting again.",
  denied: "Google access wasn't granted.",
};

/** The account that should be connected, so uploaded files stay club-owned. */
const CLUB_ACCOUNT = `${CLUB.clubAccountName}@${CLUB.emailDomain}`;

const PRIVACY = [
  "Drive access to list, preview and add files: uploads go into the right event folders. The portal never edits, moves or deletes anything in the Drive.",
  "Google's access key is encrypted with the portal's TOKEN_SECRET before it is saved in the portal's database.",
  "Owners' e-mail addresses are never shown. Files are only marked Club or Member.",
  "Only people on the club's list can sign in, and only after Google confirms their college address.",
];

const FULL_ACCESS =
  "Google's screen asks for full Drive access, because the portal adds files into folders it didn't create. The portal only adds files; it never edits, moves or deletes anything.";

/** Who will own uploaded files, and what to do if it isn't the club. */
function ownershipNote(status: ConnectionStatus): string {
  if (status.clubAccount === true) return "This is the club account, so uploaded files stay club-owned.";
  if (status.clubAccount === false) {
    return `Uploaded files will belong to ${status.account ?? "this account"}, not the club. To keep them club-owned, disconnect and connect ${CLUB_ACCOUNT} instead.`;
  }
  return `Uploaded files belong to the account connected here. Connect ${CLUB_ACCOUNT} so they stay club-owned.`;
}

const CODE = "rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[13px] text-fg";
const INPUT =
  "min-w-0 flex-1 rounded-full border border-edge bg-surface-2 px-4 py-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-gold-400";

async function Setup({ searchParams }: { searchParams: PageProps<"/setup">["searchParams"] }) {
  await connection();
  const user = await requireUser();
  if (!can(user.role, "setup")) {
    return (
      <Card className="max-w-2xl p-5 text-sm text-fg-muted sm:p-6">
        Only the President and the System admin can change how the portal connects to Google Drive.
      </Card>
    );
  }
  const sp = await searchParams;
  const status = await getStatus();
  const now = status.checkedAt;
  const note = readSetupNote((await cookies()).get(SETUP_NOTE_COOKIE)?.value);
  const flash = flashMessage(sp, status, note);

  return (
    <div className="space-y-10">
      {flash && (
        <p role="status" className="flex max-w-3xl items-center gap-3 rounded-full bg-surface-2 py-3 pl-5 pr-6 text-sm text-fg">
          <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${flash.ok ? "bg-gold-400" : "bg-flame-600"}`} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{flash.text}</span>
        </p>
      )}

      <ol className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Step n={1} done={status.configured} title="Create a Google sign-in client">
          <p>
            Follow <code className={CODE}>docs/GOOGLE-SETUP.md</code>: create a free Google Cloud project, turn on the Drive API and make an OAuth
            client. Online, put its values in Vercel&rsquo;s environment variables and redeploy (see{" "}
            <code className={CODE}>docs/DEPLOY.md</code>); on a computer, in <code className={CODE}>.env.local</code>, then restart.
          </p>
          {!status.configured && status.missing.length > 0 && (
            <p className="text-flame-400">
              Still missing:{" "}
              {status.missing.map((m, i) => (
                <Fragment key={m}>
                  {i > 0 && ", "}
                  <code className="font-mono text-[13px] font-semibold">{m}</code>
                </Fragment>
              ))}
            </p>
          )}
        </Step>

        <Step n={2} done={Boolean(status.folderId)} title="Choose the club folder">
          <p>Open the club&rsquo;s AY folder in Google Drive and paste its link here.</p>
          <form action={saveFolderAction} className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="folder" className="sr-only">
              Drive folder link
            </label>
            <input
              id="folder"
              name="folder"
              required
              placeholder={
                status.folderId ? `Saved (…${status.folderId.slice(-6)}). Paste a new link to change it` : "https://drive.google.com/drive/folders/…"
              }
              className={INPUT}
            />
            <SubmitButton busy="Saving…" variant="secondary">
              Save folder
            </SubmitButton>
          </form>
        </Step>

        <Step n={3} done={status.connected && status.access === "write"} title="Connect the club Google account">
          {status.connected ? (
            <>
              <p>
                Connected{status.account ? <> as <span className="font-semibold text-fg">{status.account}</span></> : null}
                {status.connectedAt ? `, ${timeAgo(status.connectedAt, now)}` : ""}
                {status.access === "write" ? ", with upload access." : status.access === "read" ? ", read-only." : "."}
              </p>
              {status.access === "read" && (
                <p>
                  Uploads need upload access. Reconnect and allow it on Google&rsquo;s screen; the new connection replaces this one.{" "}
                  {FULL_ACCESS}
                </p>
              )}
              <p>{ownershipNote(status)}</p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                {status.access === "read" && status.configured && <ConnectButton>Reconnect with upload access</ConnectButton>}
                <form action={disconnectAction}>
                  <SubmitButton busy="Disconnecting…" variant="danger">
                    <Unplug aria-hidden className="size-4" /> Disconnect
                  </SubmitButton>
                </form>
              </div>
            </>
          ) : (
            <>
              <p>
                Sign in with the club account, <span className="font-semibold text-fg [overflow-wrap:anywhere]">{CLUB_ACCOUNT}</span>.
                Files uploaded through the portal belong to the account connected here, so the club account keeps them club-owned
                when the board changes.
              </p>
              <p>{FULL_ACCESS}</p>
              {status.configured ? (
                <ConnectButton>Connect Google Drive</ConnectButton>
              ) : (
                <p className="text-xs text-fg-faint">Available once step 1 is done.</p>
              )}
            </>
          )}
        </Step>

        <Step n={4} done={status.source === "live"} title="Sync the Drive">
          <p>
            {status.source === "live"
              ? `Last synced ${timeAgo(status.asOf, now)}: ${formatNumber(status.itemCount)} items in “${status.rootName}”.`
              : `Until then the portal shows the saved snapshot (${formatNumber(status.itemCount)} items).`}{" "}
            A sync reads folder and file names only and takes a few seconds. Online, the portal also syncs by itself every
            day, around 6 in the morning.
          </p>
          {status.connected && status.folderId ? (
            <form action={syncAction}>
              <SubmitButton busy="Reading the Drive…">
                <RefreshCw aria-hidden className="size-4" /> {status.source === "live" ? "Sync again" : "Sync now"}
              </SubmitButton>
            </form>
          ) : (
            <p className="text-xs text-fg-faint">Available once steps 2 and 3 are done.</p>
          )}
        </Step>
      </ol>

      <Section title="What the portal can see and do">
        <Card className="max-w-3xl p-5 sm:p-6">
          <ul className="space-y-3 text-sm leading-relaxed text-fg-muted">
            {PRIVACY.map((t) => (
              <li key={t} className="flex gap-3">
                <span className="mt-0.5">
                  <DocMark state="filed" size="sm" />
                </span>
                <span className="min-w-0">{t}</span>
              </li>
            ))}
          </ul>
        </Card>
      </Section>
    </div>
  );
}

/**
 * The message after an action. Only the portal's own words are shown: a known
 * key from the link, or (for `?error=detail`) the reason this server put in
 * the setup-note cookie. Text in the link itself is never shown.
 */
function flashMessage(sp: Record<string, string | string[] | undefined>, status: ConnectionStatus, note: string | null) {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const error = one("error");
  if (error) {
    const text = error === "detail" ? note : Object.hasOwn(ERRORS, error) ? ERRORS[error] : null;
    return { ok: false, text: text ?? "Something went wrong. Try again." };
  }
  if (one("connected")) {
    return {
      ok: true,
      text: status.source === "live" ? "Connected and synced. The portal now shows the live Drive." : "Connected. Save the folder link, then sync.",
    };
  }
  if (one("synced")) return { ok: true, text: `Synced ${formatNumber(Number(one("synced")))} items from the Drive.` };
  if (one("saved")) return { ok: true, text: "Folder saved." };
  if (one("disconnected")) {
    return { ok: true, text: "Disconnected. Google access was revoked and the portal's copy of the Drive list was deleted." };
  }
  return null;
}

/** One setup step as a dark card: a round number badge (a gold tick once done), the title, then the text and form. */
function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <li className={`${cardClass()} min-w-0 p-5 sm:p-6`}>
      <div className="flex items-center gap-4">
        {done ? (
          <span className="grid size-10 shrink-0 place-items-center">
            <DocMark state="filed" size="lg" />
          </span>
        ) : (
          <span aria-hidden className="tabular grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 font-display text-xl font-bold text-fg-muted">
            {n}
          </span>
        )}
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-fg-faint">
            Step {n} · <span className={done ? "text-gold-300" : undefined}>{done ? "Done" : "To do"}</span>
          </p>
          <h2 className="font-display text-2xl font-bold uppercase leading-tight text-fg">{title}</h2>
        </div>
      </div>
      <div className="mt-4 space-y-3 text-sm leading-relaxed text-fg-muted">{children}</div>
    </li>
  );
}

/** The gold "Connect" button. A plain link, not next/link: it starts a full-page redirect to Google. */
function ConnectButton({ children }: { children: ReactNode }) {
  return (
    <a
      href="/api/google/connect"
      className={`inline-flex w-full items-center justify-center gap-3 rounded-full px-7 py-3.5 text-base font-semibold transition-colors sm:w-auto ${BUTTON_STYLES.primary}`}
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-fg">
        <GoogleMark />
      </span>
      {children}
    </a>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-4">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z" />
      <path fill="#FBBC05" d="M10.4 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.8-6z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/** A pulsing placeholder in any shape. */
function Bone({ className }: { className: string }) {
  return <div className={`animate-pulse bg-surface-2 ${className}`} />;
}

function SetupSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" aria-busy>
      {Array.from({ length: 4 }, (_, i) => (
        <Bone key={i} className="h-56 rounded-[var(--radius-card)]" />
      ))}
    </div>
  );
}
