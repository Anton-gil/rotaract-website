# RAC LICET portal

A portal for the Rotaract Club of LICET. It reads the club's Google Drive and
shows, for every event, whether the six documents are filed (report, poster,
attendance, feedback, photos, bills). Office bearers sign in, upload documents
straight into the right Drive folder, browse the Drive and see the photos and
videos.

**Status: Iteration 2.** Ready to go online on Vercel with a Neon database:
follow [docs/DEPLOY.md](docs/DEPLOY.md). It also runs on this computer.

## Run it on this computer

```
npm install
npm run db:import
npm run dev
```

`npm run db:import` loads the people list and the club folder from the
git-ignored `data` folder into the local database (`data/pglite`), once. Run
it while `npm run dev` is stopped. Then open <http://localhost:3000>.

With no Google connection, the portal shows the saved Drive inventory in
`data/snapshot/drive-inventory.csv`. To sign in with Google, see live data,
open links, preview photos and upload, follow
[docs/GOOGLE-SETUP.md](docs/GOOGLE-SETUP.md).

## Sign-in

- **Accounts:** one per @licet.ac.in address. The President or a System admin
  adds people on the People page; `npm run db:import` loads a list in bulk.
- **First sign-in is with Google**, which proves the person owns that college
  address. Straight after, they choose a password.
- **After that, two ways in, same account:** Google, or the e-mail and
  password.
- **Forgotten password:** **Forgot your password? Reset it with Google** on
  the sign-in page. After Google confirms who they are, they choose a new
  one. The President can also clear someone's password on the People page.
- **Limits:** five wrong passwords lock that address for 15 minutes. A System
  admin can unlock it sooner on the Admin page.
- **Roles:** System admin and President can do everything; only System admins
  see the Admin page. The Secretary can also add and edit events. The Vice
  President can add and edit events and approve documents or ask for changes,
  but not manage people or Drive setup. The
  Treasurer can also upload bills and mark an event as having no bills. The
  faculty coordinator can also approve documents or ask for changes. Everyone
  else can see everything and upload the other documents. The rules are in
  `src/lib/roles.ts`.
- **Pinned admins:** addresses in the `ADMIN_EMAILS` setting are always System
  admins. The People page can't change their role, clear their password or
  remove them, so the maintainer can't be locked out.

## Admin page

For whoever maintains the portal (System admins only):

- **Health:** the database, the site address, the Google keys,
  `ADMIN_EMAILS`, the Drive connection (checked live) and the last Drive
  sync (online it runs by itself every morning). A gold tick means working; a flame ring says what to fix. It also
  lists the exact redirect URIs Google Cloud needs.
- **Locked out:** who is waiting after too many wrong passwords, with Unlock.
- **Sign out everyone:** ends every session except yours.
- **Activity:** the last 100 things people did.

## Uploads

- **Where:** each document card on an event page has an **Upload** button.
  The portal names the file (for example `2026-11-05 Pattasu - Report.pdf`;
  photos and videos keep their own names) and puts it in that event's folder
  for the document, making the folder if it is missing.
- **How:** files go straight from the browser to Google in chunks, so large
  videos work and a dropped connection resumes. Each file can be up to 5 GB.
- **Add only:** a second report is a new file, and the newest one counts. The
  portal never edits, moves, renames or deletes anything in Drive. A report
  saved from the Report Studio is numbered: `… - Report.pdf`, then
  `… - Report v2.pdf`, `v3` and so on; earlier versions stay.
- **Before the first upload:** the Drive connection must have upload access.
  A connection made before uploads existed is read-only; the President presses
  **Reconnect with upload access** on Setup. Connect `rotaract@licet.ac.in` so
  uploaded files are owned by the club.

## Events, who owes what, and review

- **Adding an event:** **New event** on the Events page (President,
  Secretary, System admin). Name, short description, number, avenue, date,
  time, venue, up to three chairpersons and the SDGs. It gets its page at
  once; its Drive folders are made when the first file is uploaded. Events
  that already have Drive folders show up on their own as before, and
  **Edit event** adds these details to them.
- **Who can edit an event:** the President, the Secretary, System admins, and
  that event's chairpersons.
- **Renaming:** the old name is kept as an alias, so the event's Drive folders
  still match it.
- **Who owes a document, and by when:** by default the chairpersons owe every
  document and the Treasurer owes the bills. Each document is due a set number
  of days from the event date: poster 3 days before, photos 1 day after,
  attendance and feedback 2 days after, report 3 days after, bills 7 days
  after. **Assign** on a document card changes the person or the date, or
  marks the document as not needed. The defaults only apply to events added
  or edited on the site, so older Drive-only events don't fill anyone's list.
- **Tasks:** one-off jobs on an event ("Book the hall"), each with a person and
  a due date. Editors add and remove them; the editor or the person ticks
  them off.
- **Review:** when someone uploads a report, poster, attendance, feedback or
  bills through the portal, the document waits for review (a gold ring). The
  President or the faculty coordinator approves it (a gold tick) or asks for
  changes with a note, which counts as missing again until a new file is
  uploaded. Photos aren't reviewed. Files already on Drive before this count
  as approved.
- **Your work:** on the Overview, each person sees what they owe, what was
  sent back to them, their tasks, and (for approvers) what is waiting for
  review. Late items come first, in flame.

## Report Studio

**Write report** on an event's Report card writes its report on the club's
template and shows the PDF as it will be filed.

- **Who can write it:** the event's chairpersons, whoever the report is
  assigned to, the President, the Vice President, the Secretary and System
  admins. Everyone else gets **Read the draft** once one exists.
- **The cover:** the title, subtitle and SDGs start as the event's own and can
  be changed for the report. "Prepared by" starts as the person the report is
  assigned to, else whoever starts writing it; the name and position printed
  under it can be typed for this report. The event details (number, date,
  time, venue, avenue, chairpersons) come from the event, never retyped. Up to
  eight SDGs sit in one row; more go in two rows in a taller maroon band.
- **Write it with AI:** rough notes go in, **Copy prompt** gives a prompt for
  the writer's own AI (ChatGPT, Gemini, Claude; the portal calls no AI), and
  the reply is pasted back. The portal shows which sections it would replace,
  fill or add before changing anything, and the paste can be undone. It never
  changes the event's details or "Prepared by". Facts the AI didn't have come
  back as `[TO FILL: …]`, highlighted in flame; the PDF can't be downloaded or
  saved until every gap is filled. The prompt and the reader are in
  `src/lib/report/reply.ts`.
- **Save to Drive:** saves the finished PDF into the event's REPORTS folder
  after a confirmation, as a new version; it then waits for review like any
  upload.
- **Sections:** Introduction, Objectives, Event proceedings, Key highlights and
  Conclusion to start; they can be added, renamed, moved and removed, and each
  can start on a new page. Writing allows bold, italic, bullet and numbered
  lists and subheadings. Pasted text keeps those and drops fonts and colours.
  Empty sections stay out of the PDF.
- **Saving:** a few seconds after each change. If two people write at once,
  nothing is overwritten unseen: the second to save chooses whose version to
  keep.
- **The PDF:** built in the browser with pdf-lib on `public/report/template.pdf`
  in Poppins (14 pt text, 18 pt subheadings, 22 pt section headings), with the
  UN's SDG icons. On phones it opens in the phone's PDF viewer.

## Where things are

| Path | What |
|---|---|
| `src/config/club.ts` | Club details, the six document types, event names and folder aliases |
| `src/lib/sql.ts`, `src/lib/db.ts` | The portal's own data in Postgres: Neon online (`DATABASE_URL`), PGlite in `data/pglite` on this computer. People, sessions, settings, uploads, the Drive connection and list, the activity log, and the event tables (`events`, `event_chairs`, `event_docs`, `reviews`, `tasks`) |
| `scripts/import-local.mjs` | `npm run db:import`: loads people and settings from `data/` into either database |
| `src/lib/people.ts`, `auth.ts`, `password.ts`, `roles.ts`, `admins.ts` | Accounts, sessions, password hashing (scrypt), sign-in limits, permissions and the `ADMIN_EMAILS` pinned admins |
| `src/lib/google-signin.ts` | "Continue with Google" (OpenID Connect, sign-in only; keeps no Google token) |
| `src/lib/drive.ts` | Snapshot parser, Google OAuth for Drive, encrypted token store, Drive scan, and the two Drive writes (new folder, new file) |
| `src/lib/health.ts`, `src/app/(portal)/admin/*` | The Admin page's health checks and actions |
| `src/lib/uploads.ts`, `src/app/api/uploads/*`, `src/lib/upload-client.ts`, `src/components/upload-button.tsx` | Uploads: file checks, naming (and report versions), folders, and the browser side shared by Upload and Save to Drive |
| `src/lib/portal.ts` | Turns the Drive listing into events, gaps, Drive health and albums, with the event details, plans and reviews from the database laid over it |
| `src/lib/events.ts`, `src/lib/work.ts` | Events added on the site, chairpersons, who owes each document, reviews and tasks; and each person's "Your work" list |
| `src/app/(portal)/events/new`, `events/[slug]/edit`, `events/actions.ts`, `events/[slug]/actions.ts` | The event form, Assign, review buttons and tasks |
| `src/lib/report/*`, `src/lib/reports.ts`, `src/app/(portal)/events/[slug]/report/*`, `public/report/` | Report Studio: the PDF builder and its text format, report drafts (`report_drafts` table), the editor page, and the template, fonts and SDG icons |
| `src/app/(auth)/*` | Sign-in and first-password screens |
| `src/app/(portal)/*` | Overview, events, library, media, people, account, setup, admin |
| `src/proxy.ts` | Sends visitors without a session to the sign-in page |
| `src/components/ui.tsx` | Shared design pieces, including the gold document ticks. The rules are in [docs/DESIGN.md](docs/DESIGN.md) |
| `data/` | Local only and git-ignored: people list, local database, snapshot, and the older files `db:import` reads |

New event folders in the Drive appear automatically. To give one a nicer
name or a date, use **Edit event** on its page. Add an entry in
`src/config/club.ts` only to merge folders that use different names, or to
change which documents it needs. To say an event had no
spending, use the "No bills for this event" switch on its Bills card.

## Privacy

- `data/` (with the people list, local database and Google token) and
  `.env.local` are never committed. Online, members' addresses live only in
  the Neon database, and the settings only in Vercel's environment variables.
- The Drive connection is encrypted with `TOKEN_SECRET` before it is saved.
- Passwords are stored only as scrypt hashes, and sessions only as SHA-256
  hashes of a random token.
- Drive owners' e-mail addresses are reduced to "Club" or "Member" as soon as
  they are read, and are never stored or shown. Members' own addresses appear
  only on the People page (President and System admins) and the Admin page
  (System admins).
- The portal only ever adds files and folders to Drive. It never edits, moves
  or deletes anything there.
