# Putting the portal online

The portal runs on **Vercel** (the website) with a **Neon** database (people,
sessions, settings and the Drive list). Both have free plans that are enough
for the club. Plan on about 45 minutes, once.

Who does what:

- **The maintainer** (whoever looks after the portal) does steps 1 to 7.
- **The President**, or whoever can sign in to `rotaract@licet.ac.in`, does
  step 8. It takes about a minute.

You need:

- this project on your computer, with its `data` folder (that is where the
  people list is);
- a GitHub account that can see `Anton-gil/rotaract-website`;
- the Google Cloud project from [GOOGLE-SETUP.md](GOOGLE-SETUP.md), with its
  client ID and secret.

Nothing in these steps goes into git. Keep every value below private: no
screenshots, no group chats.

## 1. Create the database

1. Open <https://neon.com> and sign up (signing in with GitHub is fine).
2. Create a project. Name: `rac-licet`. Region: **AWS Asia Pacific (Singapore)**,
   the same place the website runs (`vercel.json` says `sin1`). Leave the rest.
3. On the project's dashboard press **Connect** and copy the connection string.
   It starts `postgresql://` and ends with `sslmode=require` (sometimes followed
   by `&channel_binding=require`).

That string is the database's password. You will paste it in two places: once
on your computer in step 2 and once in Vercel in step 4.

## 2. Load the people list into it

On your computer, open PowerShell in the project folder. Paste your string
between the single quotes:

```powershell
$env:DATABASE_URL = 'postgresql://…'
npm run db:import
Remove-Item Env:DATABASE_URL
```

It creates the tables and adds:

- every account from the old portal database (`data/portal.db`) and from
  `data/people.csv`;
- the club folder from `data/settings.json`.

It prints counts, never addresses, and it never overwrites anything, so
running it again is safe. Everyone who hasn't chosen their own password yet
will sign in with Google first.

Don't add `--with-drive` here. The President connects the Drive afresh in
step 8, as `rotaract@licet.ac.in`.

## 3. Make the token secret

`TOKEN_SECRET` encrypts the Drive connection before it is saved in the
database. Make a new one for the online portal:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Keep it in a password manager. If it is ever lost or changed, nothing else
breaks: the Drive just has to be connected again.

## 4. Put the site on Vercel

1. Open <https://vercel.com>, **Sign Up** with GitHub, plan **Hobby**.
2. **Add New… → Project**, then **Import** `rotaract-website`. If it isn't in
   the list, choose **Adjust GitHub App Permissions** and allow that repository.
3. Project name: `rac-licet` (or anything free). The site address will be
   `https://<project name>.vercel.app`.
4. Open **Environment Variables** and add these before deploying:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the Neon string from step 1 |
   | `TOKEN_SECRET` | from step 3 |
   | `ADMIN_EMAILS` | your @licet.ac.in address. Several are fine, separated by commas |
   | `GOOGLE_CLIENT_ID` | from Google Cloud |
   | `GOOGLE_CLIENT_SECRET` | from Google Cloud |
   | `GOOGLE_REDIRECT_URI` | `https://<project name>.vercel.app/api/google/callback` |

   `DRIVE_ROOT_FOLDER_ID` is optional: the club folder is already in the
   database from step 2.
5. **Deploy**. It takes a minute or two. When it finishes, check that the
   address Vercel shows is the one you put in `GOOGLE_REDIRECT_URI`. If it is
   different, fix the variable under **Settings → Environment Variables**,
   then **Deployments → ⋯ → Redeploy**.

People listed in `ADMIN_EMAILS` are always System admins. Their role, password
and access can't be changed or removed from the People page, so a mistake
there can never lock the maintainer out.

## 5. Tell Google about the online address

In <https://console.cloud.google.com>, open the project, then **Google Auth
Platform → Clients**. Open the client, find **Authorised redirect URIs** and
add both of these (keep the `localhost` ones for working on your computer):

```
https://<project name>.vercel.app/api/google/callback
https://<project name>.vercel.app/api/auth/google/callback
```

Press **Save**. They must match exactly: `https`, no slash at the end. The
portal's Admin page lists the two it expects, so you can copy them from there
later.

## 6. Stop the 7-day expiry

While the Google app is in **Testing**, Google ends the Drive connection after
7 days. Open **Google Auth Platform → Audience**:

- **If it offers Internal** (it does when the Cloud project belongs to
  licet.ac.in): choose **Internal**. Only @licet.ac.in accounts can use the
  app, which is all the portal accepts anyway. There is no 7-day limit and no
  "unverified app" screen.
- **Otherwise**: press **Publish app** and confirm. The connection stops
  expiring. Whoever connects the Drive sees "Google hasn't verified this app";
  that's expected for the club's own app, so choose **Advanced → Go to RAC LICET
  Portal**. Members signing in only share their name and e-mail address, so
  they don't see that screen.

## 7. Sign in and check

1. Open `https://<project name>.vercel.app` → **Continue with Google** → your
   @licet.ac.in account → choose a password. From then on you can sign in
   with either.
2. Open **Admin**. Every row under Health should have a gold tick except
   **Google Drive**, which waits for step 8. A row with a flame ring says what
   to fix.

## 8. Connect the club Drive (the President)

1. The President signs in to the portal (Google the first time, then a
   password).
2. On the same browser, they sign in to Google as `rotaract@licet.ac.in` too.
3. **Setup → step 3 → Connect Google Drive** → pick `rotaract@licet.ac.in` →
   allow the Drive access → back on Setup the Drive list syncs.

Files uploaded through the portal then belong to the club account, not to a
student account that disappears after graduation. If you get the rotaract@
login yourself, you can do this step instead: System admins can open Setup.

Then upload one small file on any event page and check it appears in that
event's folder in Drive.

## After that

- **Updates:** push to `main` on GitHub and Vercel puts the new version
  online by itself in a minute or two.
- **People:** add, change and remove them on the People page. Forgotten
  passwords: **Forgot your password? Reset it with Google** on the sign-in
  page, so nobody has to ask.
- **Health:** the Admin page shows if anything stops working, who is locked
  out, and what people did.
- **Daily sync:** Vercel syncs the Drive list once a day, around 6 in the
  morning (`crons` in `vercel.json`; the time there is UTC, and on the free
  plan it can start up to an hour off). Nothing to set up. A run that fails is
  under Admin → **Activity**, and isn't tried again until the next day.
- **Quiet periods:** Neon's free database sleeps when nobody uses it. The
  first visit after that takes a second longer.
- **Lost phone or leaked password:** Admin → **Sign out everyone**.

## If something goes wrong

| What you see | Fix |
|---|---|
| The site shows an error right after deploying, and Vercel's logs say `DATABASE_URL isn't set` | Add it under **Settings → Environment Variables**, then redeploy. |
| Admin → **Site address** has a flame ring | `GOOGLE_REDIRECT_URI` still points at `localhost`. Set the online one, redeploy. |
| "Access blocked: this app's request is invalid" (`redirect_uri_mismatch`) | Step 5: both URIs, exactly as the Admin page lists them. |
| "Access blocked: … has not completed the Google verification process" (`access_denied`) | Step 6: Internal or Publish app. In Testing, only listed test users get through. |
| "Access blocked" saying the college's admin hasn't approved the app | LICET's Google admin restricts outside apps. New members can't get past their first sign-in until the college's IT trusts the app's client ID (Google Admin console → **Security → API controls → App access control**). People who already chose a password can still sign in with it. |
| Admin → **Google Drive** says expired or revoked | The President presses **Connect Google Drive** on Setup again. |
| Admin → **Drive list** has a flame ring after more than 2 days | The daily sync stopped. The reason is under **Activity** on the same page; press **Sync again** on Setup to check the fix. In Vercel, **Settings → Cron Jobs** should list `/api/drive/daily-sync`. |
| You changed `TOKEN_SECRET` | Expected: connect the Drive again. Nothing else is lost. |
