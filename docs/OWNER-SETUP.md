# Owner account setup

The studio site is live at:

https://eqmghqnaqyswxymzzxwi.supabase.co/functions/v1/studio-site

## Create the first owner

1. Open the website.
2. Choose **Client portal → Create an account**.
3. Register with your email and a strong password.
4. Confirm your email.
5. Open Supabase → SQL Editor and run this query, replacing the placeholder email:

```sql
update public.profiles as p
set role = 'owner', updated_at = now()
from auth.users as u
where u.id = p.id
  and lower(u.email) = lower('YOUR_SIGNUP_EMAIL');
```

6. Sign out and sign in again. You should see the Studio workspace.

The `profiles.role` column cannot be edited by a normal client session. This is deliberate: account self-promotion would grant access to private studio records.

## Authentication redirect configuration

In Supabase → Authentication → URL Configuration:

- Site URL: `https://eqmghqnaqyswxymzzxwi.supabase.co/functions/v1/studio-site`
- Add the same address to Redirect URLs.

Confirm email is enabled before client accounts are created for real use. Set up an SMTP sender if you want branded email confirmations and password resets.

## What the owner workspace manages

Enquiries, projects and progress, project messages, clients, services, portfolio entries, journal posts, invoices, expenses, reports and public contact settings.

Payment amounts/status are administrative records only. Verify payments with the provider before marking an invoice paid.
