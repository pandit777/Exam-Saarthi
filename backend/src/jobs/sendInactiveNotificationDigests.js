import nodemailer from 'nodemailer';
import { supabaseAdmin } from '../utils/supabase.js';

const PAGE_SIZE = 500;

const subtractThreeMonths = (date) => {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() - 3);
  const lastDayOfMonth = new Date(Date.UTC(
    result.getUTCFullYear(),
    result.getUTCMonth() + 1,
    0
  )).getUTCDate();
  result.setUTCDate(Math.min(day, lastDayOfMonth));
  return result;
};

const getUnreadNotifications = async (userId) => {
  const notifications = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabaseAdmin
      .from('notifications')
      .select('title, message, created_at')
      .eq('user_id', userId)
      .eq('is_read', false)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw error;

    const page = data || [];
    notifications.push(...page);
    if (page.length < PAGE_SIZE) return notifications;
  }
};

const main = async () => {
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!gmailUser || !gmailAppPassword) {
    throw new Error('Set GMAIL_USER and GMAIL_APP_PASSWORD for the digest job.');
  }

  const now = new Date();
  const cutoff = subtractThreeMonths(now);
  const cutoffIso = cutoff.toISOString();
  const users = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabaseAdmin
      .from('users')
      .select('id, email, last_visit_at, last_notification_digest_at')
      .lte('last_visit_at', cutoffIso)
      .order('last_visit_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw error;

    const page = data || [];
    users.push(...page);
    if (page.length < PAGE_SIZE) break;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: gmailUser, pass: gmailAppPassword },
  });

  let emailsSent = 0;
  let emailsFailed = 0;

  try {
    for (const user of users) {
      const lastDigestAt = user.last_notification_digest_at
        ? new Date(user.last_notification_digest_at)
        : null;
      if (lastDigestAt && lastDigestAt > cutoff) continue;

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email || '')) {
        console.error(`❌ Inactive digest skipped: invalid email for user ${user.id}.`);
        emailsFailed += 1;
        continue;
      }

      try {
        const notifications = await getUnreadNotifications(user.id);
        if (notifications.length === 0) continue;

        const digest = notifications.map((notification, index) => {
          const createdAt = notification.created_at
            ? new Date(notification.created_at).toLocaleString()
            : 'Date unavailable';
          return `${index + 1}. ${notification.title}\n${notification.message}\nReceived: ${createdAt}`;
        }).join('\n\n');

        await transporter.sendMail({
          from: `Exam Saarthi Support <${gmailUser}>`,
          to: user.email,
          replyTo: gmailUser,
          subject: `Your unread Exam Saarthi notifications (${notifications.length})`,
          text: `You have unread notifications waiting for you:\n\n${digest}\n\nVisit Exam Saarthi to view and manage all your notifications.`,
        });

        const { error: updateError } = await supabaseAdmin
          .from('users')
          .update({ last_notification_digest_at: new Date().toISOString() })
          .eq('id', user.id);

        if (updateError) throw updateError;
        emailsSent += 1;
      } catch (error) {
        console.error(`❌ Inactive digest failed for user ${user.id}:`, error.message);
        emailsFailed += 1;
      }
    }
  } finally {
    transporter.close();
  }

  console.log(`Inactive notification digests sent: ${emailsSent}; failed or skipped: ${emailsFailed}.`);
  if (emailsFailed > 0) process.exitCode = 1;
};

main().catch((error) => {
  console.error('❌ Inactive notification digest job failed:', error.message);
  process.exitCode = 1;
});
