# Bana Creative Studio

A standalone creative-studio website and client workspace. This is a separate product and website; it is not part of the personal site at bruce-bana.github.io.

## Live web app

**Website:** https://eqmghqnaqyswxymzzxwi.supabase.co/functions/v1/studio-site

The site is served by the Supabase Edge Function `studio-site`. Its public frontend uses the Supabase publishable key only. User accounts, profile details, enquiries, project requests, messages, invoices, and studio records are stored in Supabase.

## Stack

- Static HTML, CSS and browser JavaScript. No frontend build system.
- Supabase Auth for email/password sign-up, sign-in, email confirmation and password reset.
- Supabase Postgres with Row Level Security (RLS) for user data and staff workspaces.
- Supabase Storage bucket `bana-studio-assets` for studio media.
- Supabase Edge Function to serve the site.

## Main features

### Public website
- Responsive studio landing page and service catalogue.
- Portfolio and journal content loaded from the database.
- Project enquiry form saved to the private leads table.
- Dynamic studio email, location and tagline from public settings.

### Client workspace
- Account registration and login.
- Profile details.
- Project requests and progress tracking.
- Invoices and project messages.

### Staff workspace
- Overview, enquiries and project pipeline.
- Project progress and status updates.
- Client directory and project messaging.
- Services, portfolio and journal management, including direct image uploads to Supabase Storage.
- Invoice creation, payment-status updates, expenses, per-currency reports, activity/audit history and public website settings.
- Password recovery and password change after opening the email reset link.

### Database tables
`profiles`, `services`, `portfolio_items`, `journal_posts`, `leads`, `client_projects`, `project_messages`, `invoices`, `expenses`, `site_settings`, and `activity_logs`.

All 11 public tables have RLS enabled. User passwords are handled by Supabase Auth and are not stored in the public `profiles` table. Client access is scoped to the signed-in user's own records. Staff permissions are based on the protected `profiles.role` field and cannot be self-assigned from the browser.

## Supabase project

- Project reference: `eqmghqnaqyswxymzzxwi`
- Region: `ap-south-1` (Mumbai)
- Project URL: `https://eqmghqnaqyswxymzzxwi.supabase.co`
- Frontend key: Supabase publishable key in `config.js`. It is designed to be public; RLS is the security boundary.
- Never put a Supabase secret or service-role key in `config.js` or browser code.

## One-time dashboard setup

1. In Supabase, open **Authentication → URL Configuration**.
2. Set **Site URL** to:
   `https://eqmghqnaqyswxymzzxwi.supabase.co/functions/v1/studio-site`
3. Add that exact URL to **Redirect URLs** as well. This is used for email confirmation and password-reset links.
4. Keep email confirmation enabled for production accounts. Configure your sender/SMTP settings before inviting real clients if you need branded email delivery.

## Give yourself owner access

1. Open the live website and create your account with your own email address.
2. Confirm the email address from the message Supabase sends.
3. In the Supabase SQL Editor, replace the placeholder email below with the exact address used to register and run:

```sql
update public.profiles as p
set role = 'owner', updated_at = now()
from auth.users as u
where u.id = p.id
  and lower(u.email) = lower('YOUR_SIGNUP_EMAIL');
```

4. Sign out and sign back in. The **Studio workspace** will now appear.

Do not add role-editing controls to the public frontend. Only a trusted database administrator should promote accounts to staff or owner.

## Source layout

- `index.html`, `styles.css`, `app.js`: public site and authenticated workspaces.
- `config.js`: public Supabase project URL and publishable key.
- `supabase/functions/studio-site/index.ts`: deployed static-site handler.
- `supabase/schema.sql`: database schema and row-security policy reference.
- `docs/OWNER-SETUP.md`: initial owner setup and account guidance.

## Windows test build

The separate local Windows test executable is produced by GitHub Actions from the original Flask/SQLite starter app. It is a local preview build and does not connect to this Supabase project.

- Build: [latest successful Windows test build](https://github.com/bruce-Bana/BanaCreativeStudio/actions/runs/46520411286)
- Artifact: `BanaCreativeStudio-Windows-Test`
- First-run local credentials: `%LOCALAPPDATA%\BanaCreativeStudio\INITIAL_LOGIN.txt`

The local executable and hosted Supabase website use separate databases and separate accounts. The Windows build is for testing only; use the hosted site for the Supabase-backed web workflow.

## Security notes

- RLS is enabled on all public application tables.
- The public site uses only the publishable key; never expose a secret/service-role key.
- Client profile updates are column-limited so users cannot change their own role.
- Only staff can read enquiries, expenses, activity logs, and all clients' project data.
- Public visitors can submit a contact enquiry but cannot read enquiry records.
- Do not store card details or passwords in application tables. Use a payment provider for payments.
- Configure email confirmation, password recovery, SMTP and a custom domain before a full public launch.
