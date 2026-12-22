# Backend

## Inactive notification digests

1. Run `supabase/users.sql` in the Supabase SQL Editor to add site-visit and digest timestamps.
2. In Render, create a Cron Job for this repository and branch:
   - Root directory: `backend`
   - Build command: `npm install`
   - Start command: `npm run email-inactive-digests`
   - Schedule: `0 3 * * *` (daily at 03:00 UTC)
3. Configure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GMAIL_USER`, and `GMAIL_APP_PASSWORD` on the Cron Job.

The job emails users with unread notifications after three calendar months without a site visit. It sends another digest every three months while they remain inactive. A site visit resets the inactivity period. If a user has no unread notifications, no email is sent.
