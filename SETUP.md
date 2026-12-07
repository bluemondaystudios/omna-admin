# Setting up Omnacare Administrative

Supabase project: **`vcmevjhgpqxmppxmngud`** (`https://vcmevjhgpqxmppxmngud.supabase.co`).
Each step links straight to the right screen. Do them in order; most take a minute.

## 1. Supabase project

1. **Plan:** the **free plan** while the practice tries the system out. On the free plan:
   - there are no backups to restore, so **make a backup in the app regularly** (More → Backup; Today reminds admins after 30 days), and keep the ZIP somewhere safe and private;
   - the project **pauses after about a week without use**; restore it from the [dashboard](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud) if that happens;
   - file storage is about **1 GB** (receipts and patient documents).
   Move to **Pro** ([billing](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/settings/billing)) once the practice is happy and relies on it day to day.
2. **Sign-ups off, email on:** [Sign In / Providers](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/auth/providers): turn **off** "Allow new users to sign up"; keep Email on.
3. **Authenticator app (MFA):** leave **TOTP (App Authenticator)** enabled in [Multi-Factor](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/auth/mfa). Whether the app asks for a code is a switch in the app (**More → Settings → Security**), off for now.
4. **Site address:** [URL Configuration](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/auth/url-configuration): Site URL `https://admin.omnacare.co.za` (or the address you choose).

## 2. Database (one short paste)

1. Open the [SQL editor](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/sql/new).
2. Paste [`supabase/setup/run-from-github.sql`](supabase/setup/run-from-github.sql) (about 20 lines) and press **Run**. The database downloads the full setup file from GitHub and runs it as one transaction: if anything fails, nothing is applied. The last line should show **35** tables created.
   Run it **once**, on this new project only.
   - On a computer you can instead paste all of [`supabase/setup/all-migrations.sql`](supabase/setup/all-migrations.sql). Don't try that on a phone: phones only paste part of a file that long.
   - If it says something "already exists", an earlier attempt got partly in. Stop and ask before running anything else.

## 3. The first two logins

1. [Users](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/auth/users) → **Add user** → **Create new user**, for Dr Narotam, Faatimah Essop and you. Use strong passwords and tick "Auto confirm".
2. Back in the [SQL editor](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/sql/new), paste [`supabase/setup/add-first-staff.sql`](supabase/setup/add-first-staff.sql), put the three login emails in, and Run. The last line lists all three, with their disciplines.

Everyone else is added later in the app: **More → Staff → Add** (create their login in Users first).

## 4. Connect the app (GitHub)

1. [API keys](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/settings/api-keys): copy the **publishable** key (starts `sb_publishable_`). Never the secret key.
2. [GitHub → Actions variables](https://github.com/bluemondaystudios/omna-admin/settings/variables/actions) → **New repository variable**, twice (Variables, not Secrets; both are public by design):
   - `VITE_SUPABASE_URL` = `https://vcmevjhgpqxmppxmngud.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = the publishable key
3. [GitHub → Pages](https://github.com/bluemondaystudios/omna-admin/settings/pages): Source **GitHub Actions**; Custom domain `admin.omnacare.co.za`; tick **Enforce HTTPS** once offered.
4. **DNS** (wherever omnacare.co.za is managed): CNAME `admin` → `bluemondaystudios.github.io`.

The site builds and deploys when the branch is merged into `main`.

## 5. In the app

Sign in, set up the authenticator app, then as one of the clinical directors:
- **More → Settings:** practice number (BHF/PCNS), bank details, check the VAT switch is off.
- **More → Settings → ICD-10 codes:** import the ICD-10 Master Industry Table from the National Department of Health (health.gov.za). Expect roughly 40 000+ codes.
- **More → Price list:** the usual fees with tariff codes.
- **More → Staff:** add reception and any nurses.
- **More → Backup:** make the first backup.

## Updating a database that's already set up

Each new version that changes the database comes with a short snippet that downloads just that migration (pinned to a commit) and runs it, all or nothing. Run it once in the SQL editor; running it again is harmless. The snippet for each version is in the pull request that brings it.

## If a phone is lost

[Users](https://supabase.com/dashboard/project/vcmevjhgpqxmppxmngud/auth/users) → the person → remove their MFA factor and sign them out everywhere. They set up the authenticator again when they next sign in.
