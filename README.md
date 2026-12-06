# RAC LICET portal

A portal for the Rotaract Club of LICET. It reads the club's Google Drive and
shows, for every event, whether the six documents are filed (report, poster,
attendance, feedback, photos, bills). Office bearers sign in, upload documents
straight into the right Drive folder, browse the Drive and see the photos and
videos.

**Status: Iteration 1.** Sign-in works, but the site still runs on this
computer only (`127.0.0.1`). Putting it online is a separate step.

## Run it

```
npm install
npm run dev
```

Open <http://localhost:3000> and sign in. With no Google connection, the portal
shows the saved Drive inventory in `data/snapshot/drive-inventory.csv`. To see
live data, open links, preview photos and upload, follow
[docs/GOOGLE-SETUP.md](docs/GOOGLE-SETUP.md).

## Sign-in

- **Accounts:** one per @licet.ac.in address. The first time the portal starts
  with an empty database it creates the accounts listed in `data/people.csv`
  (one `email,role` per line). After that, the President or System admin
  manages people on the People page.
- **Two ways in, same account:** Google sign-in (only if Google confirms the
  same address) or the e-mail and password.
- **First sign-in:** everyone starts with the club's starting password, and
  whichever way they sign in first, they must choose their own password
  before anything else.
- **Limits:** five wrong passwords lock that address for 15 minutes.
  Forgotten passwords are reset by the President on the People page.
- **Roles:** System admin and President can do everything. The Treasurer can
  also upload bills and mark an event as having no bills. Everyone else can
  see everything and upload the other documents. The rules are in
  `src/lib/roles.ts`.

## Uploads

- **Where:** each document card on an event page has an **Upload** button.
  The portal names the file (for example `2026-11-05 Pattasu - Report.pdf`;
  photos and videos keep their own names) and puts it in that event's folder
  for the document, making the folder if it is missing.
- **How:** files go straight from the browser to Google in chunks, so large
  videos work and a dropped connection resumes. Each file can be up to 5 GB.
- **Add only:** a second report is a new file, and the newest one counts. The
  portal never edits, moves, renames or deletes anything in Drive.
- **Before the first upload:** the Drive connection must have upload access.
  A connection made before uploads existed is read-only; the President presses
  **Reconnect with upload access** on Setup. Connect `rotaract@licet.ac.in` so
  uploaded files are owned by the club.

## Where things are

| Path | What |
|---|---|
| `src/config/club.ts` | Club details, the six document types, event names and folder aliases |
| `src/lib/db.ts` | The portal's own data in `data/portal.db` (SQLite, built into Node): people, sessions, settings, uploads |
| `src/lib/people.ts`, `auth.ts`, `password.ts`, `roles.ts` | Accounts, sessions, password hashing (scrypt), sign-in limits and permissions |
| `src/lib/google-signin.ts` | "Continue with Google" (OpenID Connect, sign-in only; keeps no Google token) |
| `src/lib/drive.ts` | Snapshot parser, Google OAuth for Drive, encrypted token store, Drive scan, and the two Drive writes (new folder, new file) |
| `src/lib/uploads.ts`, `src/app/api/uploads/*`, `src/components/upload-button.tsx` | Uploads: file checks, naming, folders, and the browser side |
| `src/lib/portal.ts` | Turns the Drive listing into events, gaps, Drive health and albums |
| `src/app/(auth)/*` | Sign-in and first-password screens |
| `src/app/(portal)/*` | Overview, events, library, media, people, account, setup |
| `src/proxy.ts` | Sends visitors without a session to the sign-in page |
| `src/components/ui.tsx` | Shared design pieces, including the gold document ticks. The rules are in [docs/DESIGN.md](docs/DESIGN.md) |
| `data/` | Local only and git-ignored: people list, database, snapshot, token, scan cache, settings |

New event folders in the Drive appear automatically. Add an entry in
`src/config/club.ts` only to give an event a nicer name, merge folders that use
different names, or change which documents it needs. To say an event had no
spending, use the "No bills for this event" switch on its Bills card.

## Privacy

- `data/` (with the people list, database and Google token) and `.env.local`
  are never committed.
- Passwords are stored only as scrypt hashes, and sessions only as SHA-256
  hashes of a random token.
- Drive owners' e-mail addresses are reduced to "Club" or "Member" as soon as
  they are read, and are never stored or shown. Members' own addresses appear
  only on the People page, for the President and System admin.
- The portal only ever adds files and folders to Drive. It never edits, moves
  or deletes anything there.
