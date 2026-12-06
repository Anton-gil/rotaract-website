# Connecting Google Drive (Phase 0)

The portal reads the club folder through **one connected Google account**, and
members' uploads are added to the Drive through it. The portal only ever
**adds** files and folders: it never edits, moves, renames or deletes anything
in the Drive. This takes about 10 minutes, once.

You need: a Google account that can open and add to the club's AY folder, and
this project running on your computer. Connect **rotaract@licet.ac.in** if you
can: files uploaded through the portal are then owned by the club, not by a
student account that will be deleted after graduation.

## 1. Create a Google Cloud project

1. Open <https://console.cloud.google.com> signed in with your account.
2. Project picker (top bar) → **New project** → name it `Rotaract Portal` → **Create**, then select it.
3. **APIs & Services → Library** → search **Google Drive API** → **Enable**.

## 2. Set up the consent screen

Open **Google Auth Platform** (left menu; older consoles call it *OAuth consent screen*).

1. **Branding**: app name `RAC LICET Portal`, support e-mail = your e-mail, developer contact = your e-mail. Save.
2. **Audience**: user type **External**, publishing status **Testing**.
   Under **Test users**, add your own Google address, and `rotaract@licet.ac.in`
   if that is the account you will connect.
3. **Data access** → **Add or remove scopes** → tick
   `https://www.googleapis.com/auth/drive` → Update → Save. (Uploads need it:
   the read-only scope can't add files, and the narrower `drive.file` scope
   can't add to folders the portal didn't create.)

> **Good to know**
> - While the app is in *Testing*, Google shows "Google hasn't verified this app".
>   That's expected for your own test app: choose **Continue**.
> - In *Testing*, Google expires the connection after **7 days**. When that
>   happens the portal says so; just press **Connect Google Drive** again.
> - To end the 7-day limit, choose **Internal** under Audience if it's offered
>   (when the Cloud project belongs to licet.ac.in), or press **Publish app**.
>   Then connect the Drive once more. [DEPLOY.md](DEPLOY.md) step 6 has the details.

## 3. Create the OAuth client

1. **Google Auth Platform → Clients → Create client**.
2. Application type: **Web application**. Name: `RAC LICET local`.
3. **Authorised redirect URIs** → **Add URI** →
   `http://localhost:3000/api/google/callback`
4. **Create**. Copy the **Client ID** and **Client secret** (you can see them again later).

## 4. Put the values in `.env.local`

In the project folder, copy `.env.example` to `.env.local` and fill it in:

```
GOOGLE_CLIENT_ID=…apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=…
GOOGLE_REDIRECT_URI=http://localhost:3000/api/google/callback
TOKEN_SECRET=…
ADMIN_EMAILS=…@licet.ac.in
```

`ADMIN_EMAILS` is the maintainer's address: it is always a System admin.

Make `TOKEN_SECRET` with:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Keep `.env.local` private. It's git-ignored, so it won't be committed.

## 5. Connect

1. Restart the dev server: `npm run dev`.
2. Open <http://localhost:3000/setup> (use `localhost`, matching the redirect URI).
3. Paste the club folder link (open the AY folder in Drive, copy the address bar) → **Save folder**.
4. **Connect Google Drive** → choose the account (rotaract@licet.ac.in if you can) → allow
   **See, edit, create and delete all of your Google Drive files**. That is Google's
   only wording for this access. The portal itself only adds files.
5. You land back on Setup with the Drive synced. Press **Sync again** whenever you want fresh data.

**Connected before uploads existed?** That connection is read-only. Setup's step 3
says so and shows **Reconnect with upload access**; press it and allow the new
access. Until then, event pages say uploads aren't open yet.

## 6. Let members sign in with Google

Everyone's first sign-in is with their @licet.ac.in Google account: that is
how the portal knows the address is theirs. Straight after, they choose a
password, and from then on either way leads to the same portal account.
Sign-in uses the same OAuth client as the Drive connection, but it asks
Google only for the member's name and e-mail address (`openid email profile`)
and keeps no Google token.

1. **Google Auth Platform → Clients** → open `RAC LICET local` → **Authorised redirect URIs** → **Add URI** →
   `http://localhost:3000/api/auth/google/callback` → **Save**. Keep the Drive URI too: the client now has two.
2. Decide who can use it. While the app is in **Testing**, Google lets only test users through, so either:
   - add each member's @licet.ac.in address under **Audience → Test users**, or
   - press **Publish app**. Sign-in asks only for basic scopes, so members don't see the "unverified app" screen.
     Whoever connects the Drive still sees it; choose **Continue**.
3. Restart the dev server. The sign-in page now shows **Continue with Google**.

Google lets someone in only when it confirms the exact @licet.ac.in address
of an account that already exists in the portal. Forgotten passwords work
the same way: **Forgot your password? Reset it with Google** on the sign-in
page, then they choose a new one.

If the college's Google admin blocks apps it hasn't approved, members see
"Access blocked" on Google's screen. People who already chose a password can
still sign in with it, but new members can't get in until the college's IT
trusts the app's client ID.

Online, the address is `https://<your site>/api/auth/google/callback`.
It always uses the same host as `GOOGLE_REDIRECT_URI`. See [DEPLOY.md](DEPLOY.md).

## What is stored, and where

Everything lives in the portal's database: `data/pglite` on this computer
(git-ignored), or the Neon database online.

| What | Details |
|---|---|
| The Drive connection | The Google refresh token, AES-256-GCM encrypted with `TOKEN_SECRET` |
| The Drive list | Names, sizes and dates of the folder's files (no contents, no e-mail addresses) |
| The club folder ID | From the Setup page or `DRIVE_ROOT_FOLDER_ID` |
| Portal accounts | E-mail, name, role, password hash and, once someone signs in with Google, their Google account ID (no Google tokens). Also sessions, the "no bills" marks, the upload log and the activity log |

`data/snapshot/drive-inventory.csv` is the inventory made earlier, used until
you connect; it stays on this computer (it contains member e-mails). The older
`data/google-token.json`, `data/settings.json`, `data/cache/drive-scan.json`
and `data/portal.db` are only read by `npm run db:import`.

**Disconnect** on the Setup page revokes the token at Google and deletes the
token and the Drive list.

## Troubleshooting

| Message | Fix |
|---|---|
| `redirect_uri_mismatch` | The URI in step 3 must be exactly `http://localhost:3000/api/google/callback`, and you must open the site on `localhost:3000`. |
| `redirect_uri_mismatch` on **Continue with Google** | Add the second URI from step 6: `http://localhost:3000/api/auth/google/callback`. |
| "That Google account has no portal account" | Pick the @licet.ac.in account on Google's screen. If it still fails, ask the President to add that address to the portal. |
| `access_denied` / "app is in testing" | Add your address under **Audience → Test users**. |
| "Drive access was not granted" | On the consent screen, tick the Google Drive permission. |
| "Google access was revoked or expired" | The 7-day testing limit; connect again. |
| Videos say "You need access" | Drive's player uses the Google account signed in to your browser; sign in with the account that can open the club folder. |
