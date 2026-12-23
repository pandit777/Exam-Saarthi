# Backend

## Inactive notification digests

1. Run `supabase/users.sql` and `supabase/contacts.sql` in the Supabase SQL Editor to enable visit tracking, digests, and in-app notifications.
2. In Render, create a Cron Job for this repository and branch:
   - Root directory: `backend`
   - Build command: `npm install`
   - Start command: `npm run email-inactive-digests`
   - Schedule: `0 3 * * *` (daily at 03:00 UTC)
3. Configure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_USER`, and `GMAIL_APP_PASSWORD` on the Cron Job.

The job emails users with unread notifications after three calendar months without a site visit. It sends another digest every three months while they remain inactive. A site visit resets the inactivity period. If a user has no unread notifications, no email is sent.

Each successful paper upload also creates an in-app notification and sends a BCC email to registered non-admin users with valid email addresses. Configure `GMAIL_USER` and `GMAIL_APP_PASSWORD` on the backend web service for these upload emails.

## Admin two-factor login

Run `supabase/admin_2fa.sql` in the Supabase SQL Editor. Admin login now requires the account password and a six-digit code sent using Supabase Auth email OTP. Configure the email provider and OTP template under Supabase Authentication settings; the template must include `{{ .Token }}`, and set the OTP expiry to 300 seconds. Supabase's default email service has delivery and rate limits, so configure a production email provider in Supabase for reliable delivery. Admin OTP delivery no longer uses the backend's `GMAIL_USER` or `GMAIL_APP_PASSWORD`; verified admin sessions expire after 12 hours.
