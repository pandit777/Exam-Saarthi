import express from 'express';
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { FRONTEND_URL } from '../utils/frontendConfig.js';
import { body, validationResult } from 'express-validator';
import { AVATAR_BUCKET, supabase, supabaseAdmin } from '../utils/supabase.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = express.Router();
const isGmailAddress = (email) => email.trim().toLowerCase().endsWith('@gmail.com');
const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();
const adminOtpExpiryMs = 5 * 60 * 1000;
const adminSessionExpiryMs = 12 * 60 * 60 * 1000;
let adminOtpTransporter = null;
const hashAdminOtp = (email, otp) => createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY)
  .update(`${email}:${otp}`)
  .digest('hex');
const getAdminOtpTransporter = (gmailUser, gmailAppPassword) => {
  if (!adminOtpTransporter) {
    adminOtpTransporter = nodemailer.createTransport({
      service: 'gmail',
      pool: true,
      maxConnections: 1,
      maxMessages: 100,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      auth: { user: gmailUser, pass: gmailAppPassword },
    });
  }
  return adminOtpTransporter;
};
const getSupabaseSessionId = (accessToken) => {
  try {
    const encodedPayload = accessToken.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/');
    if (!encodedPayload) return null;
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64').toString('utf8'));
    return typeof payload.session_id === 'string' ? payload.session_id : null;
  } catch {
    return null;
  }
};
const createRequestAuthClient = () => createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  }
);
const logUserActivity = async (req, user, action, name, details = {}) => {
  try {
    const { error } = await supabaseAdmin.from('user_logs').insert({
      user_id: user?.id || null,
      user_email: user?.email || null,
      name: name || user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Unknown',
      ip_address: req.ip || req.socket.remoteAddress || null,
      action,
      details: JSON.stringify(details),
      created_at: new Date().toISOString(),
    });

    if (error) console.error('❌ User activity log failed:', error.message);
  } catch (error) {
    console.error('❌ User activity log failed:', error.message);
  }
};
const normalizePaperYear = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const match = raw.match(/\d{4}/);
  return match ? match[0] : raw.replace(/[^\d]/g, '');
};
const sendPaperUploadNotifications = async (paper) => {
  const warnings = [];
  const users = [];
  const pageSize = 500;

  try {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabaseAdmin
        .from('users')
        .select('id, email, role')
        .order('id', { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (error) throw error;

      const page = data || [];
      users.push(...page);
      if (page.length < pageSize) break;
    }
  } catch (error) {
    console.error('❌ Paper saved but notification recipients could not be loaded:', error.message);
    return {
      notificationsCreated: 0,
      emailsSent: 0,
      emailsFailed: 0,
      notificationWarning: 'Paper saved, but notification recipients could not be loaded.',
    };
  }

  const recipients = users.filter((user) => (
    user.role !== 'admin' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email || '')
  ));
  if (recipients.length === 0) {
    return {
      notificationsCreated: 0,
      emailsSent: 0,
      emailsFailed: 0,
      notificationWarning: 'Paper saved, but no registered users with valid email addresses were found.',
    };
  }

  const title = `New paper: ${paper.paper_name}`.slice(0, 120);
  const message = [
    'A new question paper has been uploaded.',
    `Course: ${paper.course_name}`,
    `Semester: ${paper.semester}`,
    `Year: ${paper.year || 'Not specified'}`,
  ].join('\n');
  const createdNotifications = [];

  for (let offset = 0; offset < recipients.length; offset += pageSize) {
    const recipientBatch = recipients.slice(offset, offset + pageSize);
    const { data, error } = await supabaseAdmin
      .from('notifications')
      .insert(recipientBatch.map((recipient) => ({
        user_id: recipient.id,
        title,
        message,
        is_read: false,
        email_sent: false,
      })))
      .select('id, user_id');

    if (error) {
      console.error('❌ Paper saved but in-app notifications could not be created:', error.message);
      warnings.push(error.code === '42P01' || error.code === 'PGRST205'
        ? 'Run backend/supabase/contacts.sql in Supabase to enable in-app notifications.'
        : 'In-app notifications could not be created.');
      break;
    }
    createdNotifications.push(...(data || []));
  }

  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  let emailsSent = 0;

  if (!gmailUser || !gmailAppPassword) {
    warnings.push('In-app notifications were created, but paper-upload email is not configured on the backend.');
  } else {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: gmailUser, pass: gmailAppPassword },
    });

    try {
      for (let offset = 0; offset < recipients.length; offset += pageSize) {
        const recipientBatch = recipients.slice(offset, offset + pageSize);
        const [primaryRecipient, ...bccRecipients] = recipientBatch;

        try {
          const mailResult = await transporter.sendMail({
            from: `Exam Saarthi Support <${gmailUser}>`,
            to: primaryRecipient.email,
            bcc: bccRecipients.map((recipient) => recipient.email),
            replyTo: gmailUser,
            subject: `New paper uploaded: ${paper.paper_name}`,
            text: [
              'A new question paper is now available on Exam Saarthi.',
              '',
              `Paper: ${paper.paper_name}`,
              `Course: ${paper.course_name}`,
              `Semester: ${paper.semester}`,
              `Year: ${paper.year || 'Not specified'}`,
              `Open paper: ${paper.google_drive_link}`,
              '',
              'Visit Exam Saarthi to find more study resources.',
            ].join('\n'),
          });
          const acceptedEmails = new Set((mailResult.accepted || []).map((address) => (
            normalizeEmail(typeof address === 'string' ? address : address?.address)
          )));
          const acceptedRecipients = recipientBatch.filter((recipient) => (
            acceptedEmails.has(normalizeEmail(recipient.email))
          ));
          emailsSent += acceptedRecipients.length;

          if (acceptedRecipients.length < recipientBatch.length) {
            warnings.push(`Email provider accepted ${acceptedRecipients.length} of ${recipientBatch.length} addresses in a paper-upload batch.`);
          }

          const acceptedUserIds = acceptedRecipients.map((recipient) => recipient.id);
          const acceptedNotificationIds = createdNotifications
            .filter((notification) => acceptedUserIds.includes(notification.user_id))
            .map((notification) => notification.id);
          if (acceptedNotificationIds.length > 0) {
            const { error: emailStatusError } = await supabaseAdmin
              .from('notifications')
              .update({ email_sent: true })
              .in('id', acceptedNotificationIds);

            if (emailStatusError) {
              console.error('❌ Paper-upload emails sent but delivery status could not be saved:', emailStatusError.message);
              warnings.push('Email was sent, but delivery status could not be saved.');
            }
          }
        } catch (emailError) {
          console.error('❌ Paper-upload notification email failed:', emailError.message);
          warnings.push('Paper-upload email could not be sent to one or more users.');
        }
      }
    } finally {
      transporter.close();
    }
  }

  const emailsFailed = recipients.length - emailsSent;
  return {
    notificationsCreated: createdNotifications.length,
    emailsSent,
    emailsFailed,
    notificationWarning: warnings.length > 0 ? [...new Set(warnings)].join(' ') : '',
  };
};
const updateLastLogin = async (userId) => {
  try {
    const { error } = await supabaseAdmin
      .from('users')
      .update({
        active: true,
        last_login_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (error) {
      console.error('❌ Login timestamp update failed:', error.message);
    }
  } catch (error) {
    console.error('❌ Login timestamp update failed:', error.message);
  }
};

// =====================================================
// REGISTER
// =====================================================
router.post(
  '/register/send-otp',
  [
    body('email').trim().isEmail().normalizeEmail().custom(isGmailAddress).withMessage('Only Gmail addresses are allowed'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: errors.array()[0].msg });
      }

      const email = normalizeEmail(req.body.email);
      const { data: existingProfile, error: profileLookupError } = await supabaseAdmin
        .from('users')
        .select('id')
        .ilike('email', email)
        .maybeSingle();

      if (profileLookupError) {
        console.error('❌ Registration profile lookup failed:', profileLookupError.message);
        return res.status(500).json({ success: false, message: 'Unable to verify email. Please try again later.' });
      }

      if (existingProfile) {
        return res.status(409).json({ success: false, message: 'Email already registered. Please login.' });
      }

      const requestAuth = createRequestAuthClient();
      const { error: otpError } = await requestAuth.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: true },
      });

      if (otpError) {
        console.error('❌ Supabase registration OTP error:', otpError.message);
        const status = otpError.status === 429 ? 429 : 502;
        return res.status(status).json({ success: false, message: 'Unable to send verification code. Please try again later.' });
      }

      return res.json({ success: true, message: 'Verification code sent. Check your email.' });
    } catch (error) {
      console.error('❌ Registration OTP error:', error.message);
      return res.status(500).json({ success: false, message: 'Unable to send verification code. Please try again later.' });
    }
  }
);

router.post(
  '/register',
  [
    body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters'),
    body('email')
      .trim()
      .isEmail()
      .normalizeEmail()
      .custom((email) => isGmailAddress(email))
      .withMessage('Only Gmail addresses are allowed'),
    body('university').trim().isLength({ min: 2, max: 150 }).withMessage('University is required'),
    body('course').trim().isLength({ min: 2, max: 150 }).withMessage('Course is required'),
    body('password').isLength({ min: 6 }).withMessage('Password min 6 characters'),
    body('otp').trim().isLength({ min: 6, max: 6 }).isNumeric().withMessage('Enter the 6-digit verification code'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: errors.array()[0].msg,
        });
      }

      const { name, email, password, university, course, otp } = req.body;
      const normalizedEmail = normalizeEmail(email);
      console.log('📝 Register attempt:', normalizedEmail);

      const { data: existing, error: profileLookupError } = await supabaseAdmin
        .from('users')
        .select('id')
        .ilike('email', normalizedEmail)
        .maybeSingle();

      if (profileLookupError) {
        console.error('❌ Profile lookup error:', profileLookupError.message);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify email. Please try again later.',
        });
      }

      if (existing) {
        return res.status(400).json({
          success: false,
          message: 'Email already registered. Please login.',
        });
      }

      const requestAuth = createRequestAuthClient();
      const { data: verifiedOtp, error: verificationError } = await requestAuth.auth.verifyOtp({
        email: normalizedEmail,
        token: otp,
        type: 'email',
      });

      if (verificationError || !verifiedOtp?.user || !verifiedOtp?.session) {
        return res.status(400).json({ success: false, message: 'Verification code is invalid or expired. Request a new code.' });
      }

      const { data: authUpdate, error: authUpdateError } = await supabaseAdmin.auth.admin.updateUserById(
        verifiedOtp.user.id,
        {
          password,
          email_confirm: true,
          user_metadata: {
            ...verifiedOtp.user.user_metadata,
            full_name: name,
            university,
            course,
          },
        }
      );

      if (authUpdateError || !authUpdate?.user) {
        console.error('❌ Verified Supabase user update failed:', authUpdateError?.message || 'No user was returned');
        return res.status(500).json({ success: false, message: 'Unable to complete this account. Please try again later.' });
      }

      const authData = { user: authUpdate.user };

      console.log('✅ Auth user created:', authData.user.id);

      const profileData = {
        id: authData.user.id,
        email: normalizedEmail,
        name,
        university,
        course,
        role: 'user',
        active: true,
      };
      const { data: profileById, error: profileLookupByIdError } = await supabaseAdmin
        .from('users')
        .select('id')
        .eq('id', authData.user.id)
        .maybeSingle();

      let dbError = profileLookupByIdError;
      if (!dbError && profileById) {
        ({ error: dbError } = await supabaseAdmin
          .from('users')
          .update(profileData)
          .eq('id', authData.user.id));
      } else if (!dbError) {
        ({ error: dbError } = await supabaseAdmin.from('users').insert(profileData));

        if (dbError?.code === '23505' && dbError.message.includes('users_pkey')) {
          ({ error: dbError } = await supabaseAdmin
            .from('users')
            .update(profileData)
            .eq('id', authData.user.id));
        }
      }

      if (dbError) {
        console.error('❌ DB error:', dbError.message);
        return res.status(500).json({
          success: false,
          message: `Failed to create profile: ${dbError.message}`,
        });
      }

      console.log('✅ Profile saved');
      await logUserActivity(req, authData.user, 'register', name, { source: 'email' });

      const signInAuth = createRequestAuthClient();
      const { data: signedInData, error: signInError } = await signInAuth.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      const registeredUser = {
        id: authData.user.id,
        email: authData.user.email,
        name,
        university,
        course,
        role: 'user',
      };

      if (signInError || !signedInData?.session) {
        console.error('❌ Account created but automatic sign-in failed:', signInError?.message || 'No session returned');
        return res.status(201).json({
          success: true,
          requiresLogin: true,
          message: 'Registration successful. Please log in with your email and password.',
          user: registeredUser,
        });
      }

      await updateLastLogin(authData.user.id);
      return res.status(201).json({
        success: true,
        message: 'Registration successful',
        user: registeredUser,
        session: signedInData.session,
      });
    } catch (error) {
      console.error('❌ Register error:', error);
      return res.status(500).json({
        success: false,
        message: 'Server error during registration',
      });
    }
  }
);

// =====================================================
// LOGIN
// =====================================================
router.post(
  '/admin/login',
  [
    body('email').trim().isEmail().normalizeEmail().custom(isGmailAddress).withMessage('Only Gmail addresses are allowed'),
    body('password').notEmpty(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: errors.array()[0].msg });
      }

      const email = normalizeEmail(req.body.email);
      const requestAuth = createRequestAuthClient();
      const { data: authData, error: authError } = await requestAuth.auth.signInWithPassword({
        email,
        password: req.body.password,
      });

      if (authError || !authData.user) {
        return res.status(401).json({ success: false, message: 'Invalid email or password.' });
      }

      const { data: profile, error: profileError } = await supabaseAdmin
        .from('users')
        .select('role')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (profileError) throw profileError;
      if (profile?.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Admin access required.' });
      }

      const gmailUser = process.env.GMAIL_USER?.trim();
      const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
      if (!gmailUser || !gmailAppPassword) {
        return res.status(503).json({ success: false, message: 'Admin email verification is not configured. Contact support.' });
      }

      const otp = String(randomInt(100000, 1000000));
      const otpHash = hashAdminOtp(email, otp);
      const { error: challengeError } = await supabaseAdmin
        .from('admin_login_otps')
        .upsert({
          email,
          otp_hash: otpHash,
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        }, { onConflict: 'email' });

      if (challengeError) throw challengeError;

      const emailStartedAt = Date.now();
      try {
        await getAdminOtpTransporter(gmailUser, gmailAppPassword).sendMail({
          from: `"Exam Saarthi Admin" <${gmailUser}>`,
          to: email,
          subject: 'Your Exam Saarthi admin login code',
          text: `Your admin login verification code is ${otp}. It expires in 5 minutes. If you did not request this, secure your account immediately.`,
        });
      } catch (mailError) {
        await supabaseAdmin
          .from('admin_login_otps')
          .delete()
          .eq('email', email)
          .eq('otp_hash', otpHash);
        console.error('❌ Admin login OTP email failed:', {
          code: mailError.code || 'UNKNOWN',
          message: mailError.message,
          durationMs: Date.now() - emailStartedAt,
        });
        const emailErrorMessages = {
          EAUTH: 'Gmail rejected the sender credentials. Check GMAIL_USER and create a fresh Google App Password for GMAIL_APP_PASSWORD.',
          ECONNECTION: 'The backend could not connect to Gmail SMTP. The hosting provider may block SMTP; use an email provider HTTP API.',
          ETIMEDOUT: 'The Gmail SMTP connection timed out. The hosting provider may block SMTP; use an email provider HTTP API.',
          ESOCKET: 'The Gmail SMTP connection failed. Check backend network access or use an email provider HTTP API.',
          EENVELOPE: 'The email provider rejected the sender or admin email address. Check the configured email addresses.',
        };
        return res.status(503).json({
          success: false,
          message: emailErrorMessages[mailError.code]
            || 'Unable to send the verification code. Check the backend logs or email provider settings.',
        });
      }

      const { data: updatedChallenge, error: expiryError } = await supabaseAdmin
        .from('admin_login_otps')
        .update({ expires_at: new Date(Date.now() + adminOtpExpiryMs).toISOString() })
        .eq('email', email)
        .eq('otp_hash', otpHash)
        .select('email')
        .maybeSingle();

      if (expiryError) {
        console.error('❌ Admin OTP was emailed but its expiry could not be updated:', expiryError.message);
        const { error: cleanupError } = await supabaseAdmin
          .from('admin_login_otps')
          .delete()
          .eq('email', email)
          .eq('otp_hash', otpHash);
        if (cleanupError) {
          console.error('❌ Admin OTP cleanup failed:', cleanupError.message);
        }
        return res.status(500).json({ success: false, message: 'The code could not be activated. Please request a new one.' });
      }

      if (!updatedChallenge) {
        return res.status(409).json({ success: false, message: 'A newer verification code was requested. Use the latest code in your email.' });
      }

      console.info(`✅ Admin login OTP accepted by email provider in ${Date.now() - emailStartedAt}ms.`);
      return res.json({ success: true, message: 'Verification code sent to your admin email.' });
    } catch (error) {
      console.error('❌ Admin login OTP error:', error.message);
      return res.status(500).json({ success: false, message: 'Unable to start admin login. Please try again later.' });
    }
  }
);

router.post(
  '/admin/login/verify',
  [
    body('email').trim().isEmail().normalizeEmail().custom(isGmailAddress).withMessage('Only Gmail addresses are allowed'),
    body('password').notEmpty(),
    body('otp').matches(/^\d{6}$/).withMessage('Enter the 6-digit verification code.'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, message: errors.array()[0].msg });
      }

      const email = normalizeEmail(req.body.email);
      const submittedHash = hashAdminOtp(email, req.body.otp);
      const { data: challenge, error: challengeError } = await supabaseAdmin
        .from('admin_login_otps')
        .select('otp_hash')
        .eq('email', email)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();

      if (challengeError) throw challengeError;
      const storedHash = challenge?.otp_hash;
      const otpIsValid = typeof storedHash === 'string'
        && timingSafeEqual(Buffer.from(storedHash, 'hex'), Buffer.from(submittedHash, 'hex'));
      if (!otpIsValid) {
        return res.status(401).json({ success: false, message: 'Invalid or expired verification code.' });
      }

      const { data: consumedChallenge, error: consumeError } = await supabaseAdmin
        .from('admin_login_otps')
        .delete()
        .eq('email', email)
        .eq('otp_hash', storedHash)
        .gt('expires_at', new Date().toISOString())
        .select('email')
        .maybeSingle();

      if (consumeError) throw consumeError;
      if (!consumedChallenge) {
        return res.status(401).json({ success: false, message: 'Invalid or expired verification code.' });
      }

      const requestAuth = createRequestAuthClient();
      const { data: authData, error: authError } = await requestAuth.auth.signInWithPassword({
        email,
        password: req.body.password,
      });

      if (authError || !authData.user || !authData.session) {
        return res.status(401).json({ success: false, message: 'Invalid email or password.' });
      }

      const { data: profile, error: profileError } = await supabaseAdmin
        .from('users')
        .select('*')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (profileError) throw profileError;
      if (profile?.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Admin access required.' });
      }

      const sessionId = getSupabaseSessionId(authData.session.access_token);
      if (!sessionId) throw new Error('Supabase admin session ID is missing.');

      const { error: sessionError } = await supabaseAdmin
        .from('admin_2fa_sessions')
        .upsert({
          session_id: sessionId,
          user_id: authData.user.id,
          expires_at: new Date(Date.now() + adminSessionExpiryMs).toISOString(),
        }, { onConflict: 'session_id' });

      if (sessionError) throw sessionError;

      await updateLastLogin(authData.user.id);
      await logUserActivity(req, authData.user, 'login', profile.name, { source: 'email_2fa' });

      return res.json({
        success: true,
        message: 'Admin login successful.',
        user: {
          id: authData.user.id,
          email: authData.user.email,
          name: profile.name || authData.user.user_metadata?.full_name,
          mobile: profile.mobile,
          university: profile.university,
          course: profile.course,
          role: 'admin',
          avatar_url: profile.avatar_url,
        },
        session: {
          access_token: authData.session.access_token,
          refresh_token: authData.session.refresh_token,
          expires_at: authData.session.expires_at,
        },
      });
    } catch (error) {
      console.error('❌ Admin login verification error:', error.message);
      return res.status(500).json({ success: false, message: 'Unable to verify admin login. Please try again later.' });
    }
  }
);

router.post(
  '/login',
  [
    body('email')
      .trim()
      .isEmail()
      .normalizeEmail()
      .custom((email) => isGmailAddress(email))
      .withMessage('Only Gmail addresses are allowed'),
    body('password').notEmpty(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: errors.array()[0].msg,
        });
      }

      const { email, password } = req.body;
      console.log('🔐 Login attempt:', email);

      const { data: knownProfile, error: knownProfileError } = await supabaseAdmin
        .from('users')
        .select('role')
        .ilike('email', normalizeEmail(email))
        .maybeSingle();

      if (knownProfileError) throw knownProfileError;
      if (knownProfile?.role === 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Admins must sign in through the admin portal and verify their email code.',
        });
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.toLowerCase(),
        password,
      });

      if (error) {
        console.error('❌ Login error:', error.message);
        return res.status(401).json({
          success: false,
          message: 'Invalid email or password',
        });
      }

      console.log('✅ Login successful:', data.user.email);

      const { data: profile, error: profileError } = await supabaseAdmin
        .from('users')
        .select('*')
        .eq('id', data.user.id)
        .maybeSingle();

      if (profileError || !profile) {
        return res.status(403).json({
          success: false,
          message: 'Account profile is incomplete. Please contact support.',
        });
      }

      await updateLastLogin(data.user.id);
      await logUserActivity(req, data.user, 'login', profile.name, { source: 'email' });

      return res.json({
        success: true,
        message: 'Login successful',
        user: {
          id: data.user.id,
          email: data.user.email,
          name: profile?.name || data.user.user_metadata?.full_name,
          mobile: profile?.mobile || data.user.user_metadata?.mobile,
          university: profile?.university || data.user.user_metadata?.university,
          course: profile?.course || data.user.user_metadata?.course,
          role: profile?.role || 'user',
          avatar_url: profile?.avatar_url,
        },
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_at: data.session.expires_at,
        },
      });
    } catch (error) {
      console.error('❌ Login error:', error);
      return res.status(500).json({
        success: false,
        message: 'Server error',
      });
    }
  }
);

// =====================================================
// GOOGLE OAUTH - Get URL
// =====================================================
router.get('/google', async (req, res) => {
  try {
    console.log('🔵 Google OAuth URL requested');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${FRONTEND_URL}/dashboard`,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });

    if (error) throw error;

    console.log('✅ Google URL generated');

    return res.json({
      success: true,
      url: data.url,
    });
  } catch (error) {
    console.error('❌ Google OAuth error:', error);
    return res.status(500).json({
      success: false,
      message: 'Google OAuth failed',
    });
  }
});

// =====================================================
// OAUTH CALLBACK - Sync user to DB
// =====================================================
router.post('/oauth-callback', async (req, res) => {
  try {
    const { access_token, signup_profile: signupProfile } = req.body;

    if (!access_token) {
      return res.status(400).json({
        success: false,
        message: 'Access token required',
      });
    }

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser(access_token);

    if (userError || !user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid token',
      });
    }

    if (!isGmailAddress(user.email || '')) {
      return res.status(403).json({
        success: false,
        message: 'Only Gmail accounts are allowed.',
      });
    }

    const signupEmailMatches = normalizeEmail(signupProfile?.email) === normalizeEmail(user.email);
    if (signupProfile && !signupEmailMatches) {
      return res.status(403).json({
        success: false,
        message: 'The selected Google account must match the Gmail address entered for registration.',
      });
    }
    const signupName = String(signupProfile?.name || '').trim();
    const signupUniversity = String(signupProfile?.university || '').trim();
    const signupCourse = String(signupProfile?.course || '').trim();
    const hasSignupDetails = signupEmailMatches
      && signupName.length >= 2 && signupName.length <= 100
      && signupUniversity.length >= 2 && signupUniversity.length <= 150
      && signupCourse.length >= 2 && signupCourse.length <= 150;

    console.log('✅ OAuth user:', user.email);

    // Check if profile exists
    const { data: existingProfile, error: profileLookupError } = await supabaseAdmin
      .from('users')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (profileLookupError) throw profileLookupError;

    let profile = existingProfile;
    if (existingProfile?.role === 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Admins must sign in through the admin portal and verify their email code.',
      });
    }

    // Create if not exists
    if (!existingProfile) {
      console.log('🔵 Creating profile for Google user');

      const newProfile = {
        id: user.id,
        email: user.email,
        name:
          (hasSignupDetails && signupName) ||
          user.user_metadata?.full_name ||
          user.user_metadata?.name ||
          user.email.split('@')[0],
        university: hasSignupDetails ? signupUniversity : null,
        course: hasSignupDetails ? signupCourse : null,
        avatar_url:
          user.user_metadata?.avatar_url ||
          user.user_metadata?.picture ||
          null,
        role: 'user',
        active: true,
        last_login_at: new Date().toISOString(),
      };

      const { data: created, error: createError } = await supabaseAdmin
        .from('users')
        .upsert(newProfile, { onConflict: 'id' })
        .select()
        .single();

      if (createError) {
        throw createError;
      } else {
        profile = created;
        console.log('✅ Profile created or updated');
      }
    } else {
      await updateLastLogin(user.id);
    }

    await logUserActivity(
      req,
      user,
      existingProfile ? 'oauth_login' : 'register',
      profile?.name,
      { source: 'google' }
    );

    return res.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: profile?.name,
        avatar_url: profile?.avatar_url,
        mobile: profile?.mobile,
        university: profile?.university,
        course: profile?.course,
        role: profile?.role || 'user',
      },
      session: {
        access_token,
      },
    });
  } catch (error) {
    console.error('❌ OAuth callback error:', error);
    return res.status(500).json({
      success: false,
      message: 'OAuth callback failed',
    });
  }
});

// =====================================================
// LOGOUT
// =====================================================
router.post('/logout', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'No token' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ success: false, message: 'No token' });
  }

  try {
    const { data: { user } } = await supabase.auth.getUser(token);
    const { error } = await supabaseAdmin.auth.admin.signOut(token, 'global');
    if (error) {
      console.error('❌ Logout error:', error.message);
      return res.status(500).json({ success: false, message: 'Unable to log out' });
    }

    const sessionId = getSupabaseSessionId(token);
    if (sessionId) {
      const { error: sessionError } = await supabaseAdmin
        .from('admin_2fa_sessions')
        .delete()
        .eq('session_id', sessionId);
      if (sessionError) {
        console.error('❌ Admin session cleanup failed:', sessionError.message);
        return res.status(500).json({ success: false, message: 'Unable to complete logout' });
      }
    }

    if (user) await logUserActivity(req, user, 'logout', user.user_metadata?.full_name);
  } catch (error) {
    console.error('❌ Logout error:', error);
    return res.status(500).json({ success: false, message: 'Unable to log out' });
  }

  return res.json({ success: true, message: 'Logged out' });
});

// =====================================================
// UPDATE PROFILE
// =====================================================
router.patch('/profile', async (req, res) => {
  try {
    // The body fallback lets users recover from old sessions whose JWT became
    // too large after a base64 avatar was stored in auth metadata.
    const token = req.headers.authorization?.replace('Bearer ', '') || req.body?.access_token;
    if (!token) {
      return res.status(401).json({ success: false, message: 'No token' });
    }

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser(token);

    if (userError || !user) {
      return res.status(401).json({ success: false, message: 'Invalid token' });
    }

    const { name, mobile, university, course, avatar_url } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanMobile = String(mobile || '').trim();
    const cleanUniversity = String(university || '').trim();
    const cleanCourse = String(course || '').trim();
    const hasAvatarUpdate = Object.prototype.hasOwnProperty.call(req.body || {}, 'avatar_url');
    if (hasAvatarUpdate && avatar_url && (!String(avatar_url).startsWith('data:image/') || String(avatar_url).length > 600000)) {
      return res.status(400).json({ success: false, message: 'Please upload an image smaller than 450 KB.' });
    }
    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ success: false, message: 'Name must be 2-100 characters' });
    }

    let avatarUrl;
    if (hasAvatarUpdate && avatar_url) {
      const match = String(avatar_url).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ success: false, message: 'Invalid image data.' });
      }

      const [, contentType, encodedImage] = match;
      const imageBuffer = Buffer.from(encodedImage, 'base64');
      const extension = contentType.split('/')[1].replace('jpeg', 'jpg');
      const filePath = `${user.id}/avatar-${Date.now()}.${extension}`;
      let { error: uploadError } = await supabaseAdmin.storage
        .from(AVATAR_BUCKET)
        .upload(filePath, imageBuffer, { contentType, upsert: true, cacheControl: '31536000' });

      if (uploadError?.message?.toLowerCase().includes('bucket not found')) {
        await supabaseAdmin.storage.createBucket(AVATAR_BUCKET, { public: true });
        ({ error: uploadError } = await supabaseAdmin.storage
          .from(AVATAR_BUCKET)
          .upload(filePath, imageBuffer, { contentType, upsert: true, cacheControl: '31536000' }));
      }

      if (uploadError) {
        console.error('❌ Avatar upload error:', uploadError.message);
        return res.status(500).json({ success: false, message: 'Unable to save profile photo. Please try again.' });
      }

      const { data: publicUrlData } = supabaseAdmin.storage.from(AVATAR_BUCKET).getPublicUrl(filePath);
      avatarUrl = publicUrlData.publicUrl;
    } else if (hasAvatarUpdate) {
      avatarUrl = null;
    }

    const profileUpdate = {
      name: cleanName,
      mobile: cleanMobile,
      university: cleanUniversity,
      course: cleanCourse,
    };
    if (hasAvatarUpdate) profileUpdate.avatar_url = avatarUrl;

    let profileUpdateWithoutAvatar = false;
    let { data: profile, error: profileError } = await supabaseAdmin
      .from('users')
      .update(profileUpdate)
      .eq('id', user.id)
      .select('*')
      .single();

    if (profileError && hasAvatarUpdate && profileError.message?.toLowerCase().includes('avatar_url')) {
      // Keep profile updates working until the users.sql migration is applied.
      profileUpdateWithoutAvatar = true;
      ({ data: profile, error: profileError } = await supabaseAdmin
        .from('users')
        .update({ name: cleanName, mobile: cleanMobile, university: cleanUniversity, course: cleanCourse })
        .eq('id', user.id)
        .select('*')
        .single());
    }

    if (profileError) {
      console.error('❌ Profile update error:', profileError.message);
      return res.status(500).json({ success: false, message: 'Unable to update profile' });
    }

    const { avatar_url: _oldAvatar, picture: _oldPicture, ...metadataWithoutAvatar } = user.user_metadata || {};
    const nextMetadata = {
      ...metadataWithoutAvatar,
      full_name: cleanName,
      mobile: cleanMobile,
      university: cleanUniversity,
      course: cleanCourse,
    };
    if (profileUpdateWithoutAvatar && hasAvatarUpdate) nextMetadata.avatar_url = avatarUrl || null;

    const { data: authUpdate, error: authUpdateError } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...nextMetadata,
      },
    });

    if (authUpdateError) {
      console.error('❌ Profile metadata update error:', authUpdateError.message);
      return res.status(500).json({ success: false, message: 'Unable to save profile details' });
    }

    await logUserActivity(req, authUpdate.user, 'profile_update', cleanName);

    return res.json({
      success: true,
      message: 'Profile updated successfully',
      profile: {
        ...profile,
        name: cleanName,
        mobile: cleanMobile,
        university: cleanUniversity,
        course: cleanCourse,
        avatar_url: profile.avatar_url || nextMetadata.avatar_url || null,
      },
      user: authUpdate.user,
    });
  } catch (error) {
    console.error('❌ Profile update error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

// =====================================================
// GET ME
// =====================================================
router.get('/me', async (req, res) => {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (!token) {
      return res.status(401).json({ success: false, message: 'No token' });
    }

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(token);

    if (error || !user) {
      return res.status(401).json({ success: false, message: 'Invalid token' });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('users')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) {
      console.error('❌ Profile lookup error:', profileError.message);
      return res.status(500).json({ success: false, message: 'Unable to load user profile' });
    }

    return res.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: profile?.name || user.user_metadata?.full_name || user.user_metadata?.name,
        mobile: profile?.mobile || user.user_metadata?.mobile,
        university: profile?.university || user.user_metadata?.university,
        course: profile?.course || user.user_metadata?.course,
        role: profile?.role || 'user',
        avatar_url: profile?.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

router.post('/visit', requireAuth, async (req, res) => {
  try {
    const lastVisitAt = new Date().toISOString();
    const { data: updatedProfile, error: updateError } = await supabaseAdmin
      .from('users')
      .update({ last_visit_at: lastVisitAt })
      .eq('id', req.user.id)
      .select('id')
      .maybeSingle();

    if (updateError) {
      if (updateError.code === '42703' || updateError.code === 'PGRST204') {
        return res.status(503).json({
          success: false,
          message: 'Site visit tracking is not set up yet. Run backend/supabase/users.sql in the Supabase SQL Editor.',
        });
      }
      throw updateError;
    }

    if (!updatedProfile) {
      const metadata = req.user.user_metadata || {};
      const { error: insertError } = await supabaseAdmin
        .from('users')
        .insert({
          id: req.user.id,
          email: req.user.email || null,
          name: metadata.full_name || metadata.name || null,
          university: metadata.university || null,
          course: metadata.course || null,
          role: 'user',
          active: true,
          last_visit_at: lastVisitAt,
        });

      if (insertError?.code === '23505') {
        const { data: retriedProfile, error: retryError } = await supabaseAdmin
          .from('users')
          .update({ last_visit_at: lastVisitAt })
          .eq('id', req.user.id)
          .select('id')
          .maybeSingle();

        if (retryError) throw retryError;
        if (!retriedProfile) throw insertError;
      } else if (insertError) {
        if (insertError.code === '42703' || insertError.code === 'PGRST204') {
          return res.status(503).json({
            success: false,
            message: 'Site visit tracking is not set up yet. Run backend/supabase/users.sql in the Supabase SQL Editor.',
          });
        }
        throw insertError;
      }
    }

    return res.json({ success: true, lastVisitAt });
  } catch (error) {
    console.error('❌ Site visit update failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to update site visit activity.' });
  }
});

router.get('/notifications', requireAuth, async (req, res) => {
  try {
    const { count: unreadCount, error: countError } = await supabaseAdmin
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', req.user.id)
      .eq('is_read', false);

    if (countError) {
      if (countError.code === '42P01' || countError.code === 'PGRST205') {
        return res.status(503).json({
          success: false,
          message: 'Notifications are not set up yet. Run backend/supabase/contacts.sql in the Supabase SQL Editor.',
        });
      }
      throw countError;
    }

    const notifications = [];
    const pageSize = 500;

    if (req.query.all !== 'true') {
      const { data, error } = await supabaseAdmin
        .from('notifications')
        .select('id, title, message, is_read, created_at')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .limit(50);

      if (error) throw error;
      return res.json({ success: true, notifications: data || [], unreadCount: unreadCount || 0 });
    }

    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabaseAdmin
        .from('notifications')
        .select('id, title, message, is_read, created_at')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') {
          return res.status(503).json({
            success: false,
            message: 'Notifications are not set up yet. Run backend/supabase/contacts.sql in the Supabase SQL Editor.',
          });
        }
        throw error;
      }

      const page = data || [];
      notifications.push(...page);
      if (page.length < pageSize) break;
    }

    return res.json({ success: true, notifications, unreadCount: unreadCount || 0 });
  } catch (error) {
    console.error('❌ Notification lookup failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to load notifications.' });
  }
});

router.post(
  '/notifications/read',
  requireAuth,
  [body('notificationId').isUUID().withMessage('Invalid notification.')],
  async (req, res) => {
    try {
      const validationErrors = validationResult(req);
      if (!validationErrors.isEmpty()) {
        return res.status(400).json({ success: false, message: validationErrors.array()[0].msg });
      }

      const { data, error } = await supabaseAdmin
        .from('notifications')
        .update({ is_read: true })
        .eq('id', req.body.notificationId)
        .eq('user_id', req.user.id)
        .select('id')
        .maybeSingle();

      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') {
          return res.status(503).json({
            success: false,
            message: 'Notifications are not set up yet. Run backend/supabase/contacts.sql in the Supabase SQL Editor.',
          });
        }
        throw error;
      }
      if (!data) return res.status(404).json({ success: false, message: 'Notification not found.' });

      return res.json({ success: true });
    } catch (error) {
      console.error('❌ Notification update failed:', error.message);
      return res.status(500).json({ success: false, message: 'Unable to update notification.' });
    }
  }
);

router.post('/notifications/read-all', requireAuth, async (req, res) => {
  try {
    const { error } = await supabaseAdmin
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', req.user.id)
      .eq('is_read', false);

    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return res.status(503).json({
          success: false,
          message: 'Notifications are not set up yet. Run backend/supabase/contacts.sql in the Supabase SQL Editor.',
        });
      }
      throw error;
    }

    return res.json({ success: true });
  } catch (error) {
    console.error('❌ Notification update failed:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to update notifications.' });
  }
});

const verifyAdmin = async (req) => {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.body?.access_token;
  if (!token) {
    throw new Error('Authorization token required');
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);

  if (error || !user) {
    throw new Error('Invalid token');
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('users')
    .select('role, email, name')
    .eq('id', user.id)
    .single();

  if (profileError || profile?.role !== 'admin') {
    throw new Error('Admin access required');
  }

  const sessionId = getSupabaseSessionId(token);
  if (!sessionId) {
    throw new Error('Admin email verification required');
  }

  const { data: verifiedSession, error: sessionError } = await supabaseAdmin
    .from('admin_2fa_sessions')
    .select('session_id')
    .eq('session_id', sessionId)
    .eq('user_id', user.id)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();

  if (sessionError) throw sessionError;
  if (!verifiedSession) {
    throw new Error('Admin email verification required');
  }

  return { user, profile };
};

router.get('/admin/session', async (req, res) => {
  try {
    const { user, profile } = await verifyAdmin(req);
    return res.json({
      success: true,
      user: { id: user.id, email: user.email, name: profile.name, role: 'admin' },
    });
  } catch (error) {
    return res.status(403).json({ success: false, message: error.message });
  }
});

router.post(
  '/admin/notifications',
  [
    body('recipientIds')
      .isArray({ min: 1, max: 500 })
      .withMessage('Select between 1 and 500 users for each notification.'),
    body('recipientIds.*').isUUID().withMessage('Invalid notification recipient.'),
    body('title').trim().isLength({ min: 1, max: 120 }).withMessage('Title must be between 1 and 120 characters.'),
    body('message').trim().isLength({ min: 1, max: 5000 }).withMessage('Message must be between 1 and 5000 characters.'),
  ],
  async (req, res) => {
    try {
      const validationErrors = validationResult(req);
      if (!validationErrors.isEmpty()) {
        return res.status(400).json({ success: false, message: validationErrors.array()[0].msg });
      }

      const { user: adminUser, profile } = await verifyAdmin(req);
      const recipientIds = [...new Set(req.body.recipientIds)];
      const title = req.body.title.trim();
      const message = req.body.message.trim();

      const { data: profiles, error: profileError } = await supabaseAdmin
        .from('users')
        .select('id, email, role')
        .in('id', recipientIds);

      if (profileError) throw profileError;

      const profilesById = new Map((profiles || []).map((recipient) => [recipient.id, recipient]));
      const recipients = recipientIds.map((id) => profilesById.get(id));
      if (recipients.some((recipient) => !recipient)) {
        return res.status(400).json({ success: false, message: 'One or more selected users could not be found.' });
      }
      if (recipients.some((recipient) => recipient.role === 'admin')) {
        return res.status(400).json({ success: false, message: 'Notifications can only be sent to regular users.' });
      }
      if (recipients.some((recipient) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email || ''))) {
        return res.status(400).json({ success: false, message: 'One or more selected users do not have a valid email address.' });
      }

      const gmailUser = process.env.GMAIL_USER?.trim();
      const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');

      const { data: createdNotifications, error: insertError } = await supabaseAdmin
        .from('notifications')
        .insert(recipients.map((recipient) => ({
          user_id: recipient.id,
          title,
          message,
          is_read: false,
          email_sent: false,
        })))
        .select('id, user_id');

      if (insertError) {
        if (insertError.code === '42P01' || insertError.code === 'PGRST205') {
          return res.status(503).json({
            success: false,
            message: 'Notifications are not set up yet. Run backend/supabase/contacts.sql in the Supabase SQL Editor.',
          });
        }
        throw insertError;
      }

      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: gmailUser, pass: gmailAppPassword },
      });

      let emailsSent = 0;
      let warning = '';
      if (!gmailUser || !gmailAppPassword) {
        warning = 'In-app notifications were created, but email is not configured on the backend.';
      } else {
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: { user: gmailUser, pass: gmailAppPassword },
        });

        try {
          const [primaryRecipient, ...bccRecipients] = recipients;
          const mailResult = await transporter.sendMail({
            from: `Exam Saarthi Support <${gmailUser}>`,
            to: primaryRecipient.email,
            bcc: bccRecipients.map((recipient) => recipient.email),
            replyTo: gmailUser,
            subject: `Exam Saarthi: ${title}`,
            text: `${title}\n\n${message}\n\nRegards,\nExam Saarthi Support`,
          });
          const acceptedEmails = new Set((mailResult.accepted || []).map((address) => (
            normalizeEmail(typeof address === 'string' ? address : address?.address)
          )));
          const acceptedUserIds = recipients
            .filter((recipient) => acceptedEmails.has(normalizeEmail(recipient.email)))
            .map((recipient) => recipient.id);
          emailsSent = acceptedUserIds.length;
          if (emailsSent < recipients.length) {
            warning = `The email provider accepted ${emailsSent} of ${recipients.length} recipient addresses.`;
          }

          const acceptedNotificationIds = (createdNotifications || [])
            .filter((notification) => acceptedUserIds.includes(notification.user_id))
            .map((notification) => notification.id);
          if (acceptedNotificationIds.length > 0) {
            const { error: emailStatusError } = await supabaseAdmin
              .from('notifications')
              .update({ email_sent: true })
              .in('id', acceptedNotificationIds);
            if (emailStatusError) {
              console.error('❌ Notification emails sent but delivery status could not be saved:', emailStatusError.message);
              warning = `${warning ? `${warning} ` : ''}Email delivery status could not be saved.`;
            }
          }
        } catch (emailError) {
          console.error('❌ Bulk notification email failed:', emailError.message);
          warning = 'In-app notifications were created, but the email could not be sent.';
        }
      }

      await logUserActivity(req, adminUser, 'notification_sent', profile.name, {
        recipient_count: recipients.length,
      });

      return res.json({
        success: true,
        notificationsCreated: (createdNotifications || []).length,
        emailsSent,
        emailsFailed: recipients.length - emailsSent,
        warning,
      });
    } catch (error) {
      console.error('❌ Admin notification send failed:', error.message);
      const status = ['Admin access required', 'Invalid token', 'Authorization token required'].includes(error.message) ? 403 : 500;
      return res.status(status).json({ success: false, message: error.message || 'Unable to send notifications.' });
    }
  }
);

router.post('/admin/users', async (req, res) => {
  try {
    await verifyAdmin(req);

    const authUsers = [];
    const perPage = 1000;
    let page = 1;

    while (true) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
      if (error) throw error;

      const pageUsers = data?.users || [];
      authUsers.push(...pageUsers);
      if (pageUsers.length < perPage) break;
      page += 1;
    }

    const profilesById = new Map();
    for (let index = 0; index < authUsers.length; index += 100) {
      const userIds = authUsers.slice(index, index + 100).map((authUser) => authUser.id);
      const { data: profiles, error } = await supabaseAdmin
        .from('users')
        .select('*')
        .in('id', userIds);

      if (error) throw error;
      profiles?.forEach((profile) => profilesById.set(profile.id, profile));
    }

    const usersMissingProfiles = authUsers.filter((authUser) => !profilesById.has(authUser.id));
    if (usersMissingProfiles.length > 0) {
      const missingProfiles = usersMissingProfiles.map((authUser) => ({
        id: authUser.id,
        email: authUser.email || null,
        name: authUser.user_metadata?.full_name || authUser.user_metadata?.name || null,
        university: authUser.user_metadata?.university || null,
        course: authUser.user_metadata?.course || null,
        role: 'user',
        active: true,
      }));
      const { data: createdProfiles, error } = await supabaseAdmin
        .from('users')
        .upsert(missingProfiles, { onConflict: 'id' })
        .select('*');

      if (error) throw error;
      createdProfiles?.forEach((profile) => profilesById.set(profile.id, profile));
    }

    const users = authUsers.map((authUser) => {
      const profile = profilesById.get(authUser.id) || {};
      return {
        ...profile,
        id: authUser.id,
        email: profile.email || authUser.email,
        name: profile.name || authUser.user_metadata?.full_name || authUser.user_metadata?.name || authUser.email?.split('@')[0],
        role: profile.role || 'user',
        active: profile.active ?? true,
        last_login_at: profile.last_login_at || authUser.last_sign_in_at,
        created_at: profile.created_at || authUser.created_at,
      };
    });

    users.sort((first, second) => new Date(second.created_at || 0) - new Date(first.created_at || 0));
    return res.json({ success: true, users });
  } catch (error) {
    const status = error.message === 'Admin access required' || error.message === 'Invalid token' || error.message === 'Authorization token required' ? 403 : 500;
    return res.status(status).json({ success: false, message: error.message || 'Unable to fetch users' });
  }
});

router.post('/admin/logs', async (req, res) => {
  try {
    await verifyAdmin(req);

    const { data, error } = await supabaseAdmin
      .from('user_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      if (error.message.includes('does not exist') || error.code === '42P01') {
        return res.json({ success: true, logs: [] });
      }
      throw error;
    }

    return res.json({ success: true, logs: data || [] });
  } catch (error) {
    return res.status(403).json({ success: false, message: error.message || 'Unable to fetch logs' });
  }
});

router.post(
  '/contacts',
  [
    body('name').trim().isLength({ min: 1, max: 120 }).withMessage('Name must be between 1 and 120 characters.'),
    body('email').trim().isEmail().normalizeEmail().withMessage('Enter a valid email address.'),
    body('university').trim().isLength({ min: 1, max: 200 }).withMessage('Select a university.'),
    body('course').optional({ nullable: true }).trim().isLength({ max: 120 }).withMessage('Course must be at most 120 characters.'),
    body('message').trim().isLength({ min: 1, max: 5000 }).withMessage('Message must be between 1 and 5000 characters.'),
  ],
  async (req, res) => {
    try {
      const validationErrors = validationResult(req);
      if (!validationErrors.isEmpty()) {
        return res.status(400).json({ success: false, message: validationErrors.array()[0].msg });
      }

      const contact = {
        name: String(req.body.name).trim(),
        email: normalizeEmail(req.body.email),
        university: String(req.body.university).trim(),
        course: String(req.body.course || '').trim() || null,
        message: String(req.body.message).trim(),
        status: 'new',
      };
      const { data: savedContact, error: saveError } = await supabaseAdmin
        .from('contacts')
        .insert(contact)
        .select('id')
        .single();

      if (saveError) {
        if (saveError.code === '42P01' || saveError.code === 'PGRST205') {
          return res.status(503).json({
            success: false,
            message: 'Contact form is not set up yet. Run backend/supabase/contacts.sql in the Supabase SQL Editor.',
          });
        }
        throw saveError;
      }

      const gmailUser = process.env.GMAIL_USER?.trim();
      const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
      if (!gmailUser || !gmailAppPassword) {
        return res.status(202).json({
          success: true,
          emailSent: false,
          message: 'Your message was saved, but the support email alert is not configured.',
        });
      }

      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: gmailUser, pass: gmailAppPassword },
      });

      try {
        await transporter.sendMail({
          from: `Exam Saarthi Contact Form <${gmailUser}>`,
          to: 'igupyq@gmail.com',
          replyTo: contact.email,
          subject: 'New Exam Saarthi contact form submission',
          text: [
            'A new contact form message was submitted.',
            '',
            `Name: ${contact.name}`,
            `Email: ${contact.email}`,
            `University: ${contact.university}`,
            `Course: ${contact.course || 'Not provided'}`,
            '',
            'Message:',
            contact.message,
            '',
            `Contact record: ${savedContact.id}`,
          ].join('\n'),
        });
      } catch (emailError) {
        console.error('❌ Contact form saved but support email failed:', emailError.message);
        return res.status(202).json({
          success: true,
          emailSent: false,
          message: 'Your message was saved, but the support email alert could not be delivered.',
        });
      } finally {
        transporter.close();
      }

      return res.status(201).json({ success: true, emailSent: true, contactId: savedContact.id });
    } catch (error) {
      console.error('❌ Contact form submission failed:', error.message);
      return res.status(500).json({ success: false, message: 'Unable to save your contact message.' });
    }
  }
);

router.post('/admin/contacts/list', async (req, res) => {
  try {
    await verifyAdmin(req);

    const { data, error } = await supabaseAdmin
      .from('contacts')
      .select('id, name, email, university, course, message, status, response, responded_at, created_at')
      .eq('status', 'new')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) {
      if (error.code === '42P01' || error.code === '42703') {
        return res.status(503).json({
          success: false,
          message: 'Contact queries are not set up yet. Run backend/supabase/contacts.sql in the Supabase SQL Editor.',
        });
      }
      throw error;
    }

    return res.json({ success: true, contacts: data || [] });
  } catch (error) {
    console.error('❌ Admin contact query lookup failed:', error.message);
    const status = ['Admin access required', 'Invalid token', 'Authorization token required'].includes(error.message) ? 403 : 500;
    return res.status(status).json({ success: false, message: error.message || 'Unable to load contact queries.' });
  }
});

router.post(
  '/admin/contacts/reply',
  [
    body('contactId')
      .custom((value) => (
        (typeof value === 'string' || typeof value === 'number')
        && String(value).trim().length > 0
        && String(value).trim().length <= 100
      ))
      .withMessage('Invalid contact query.'),
    body('response').trim().isLength({ min: 1, max: 5000 }).withMessage('Reply must be between 1 and 5000 characters.'),
  ],
  async (req, res) => {
    try {
      const validationErrors = validationResult(req);
      if (!validationErrors.isEmpty()) {
        return res.status(400).json({ success: false, message: validationErrors.array()[0].msg });
      }

      const { user: adminUser, profile } = await verifyAdmin(req);
      const contactId = String(req.body.contactId).trim();
      const response = req.body.response.trim();
      const gmailUser = process.env.GMAIL_USER?.trim();
      const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');

      if (!gmailUser || !gmailAppPassword) {
        return res.status(503).json({
          success: false,
          message: 'Email replies are not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD on the backend.',
        });
      }

      const { data: contact, error: contactError } = await supabaseAdmin
        .from('contacts')
        .select('id, name, email')
        .eq('id', contactId)
        .maybeSingle();

      if (contactError) throw contactError;
      if (!contact) return res.status(404).json({ success: false, message: 'Contact query not found.' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email || '')) {
        return res.status(400).json({ success: false, message: 'This contact query has no valid reply email address.' });
      }

      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: gmailUser, pass: gmailAppPassword },
      });

      try {
        await transporter.sendMail({
          from: `Exam Saarthi Support <${gmailUser}>`,
          to: contact.email,
          replyTo: gmailUser,
          subject: 'Response to your Exam Saarthi query',
          text: `Hi ${contact.name || 'there'},\n\n${response}\n\nRegards,\nExam Saarthi Support`,
        });
      } catch (emailError) {
        console.error('❌ Contact reply email failed:', emailError.message);
        return res.status(502).json({ success: false, message: 'Unable to send the reply email. Check the backend email configuration and try again.' });
      }

      const respondedAt = new Date().toISOString();
      const { data: updatedContact, error: updateError } = await supabaseAdmin
        .from('contacts')
        .update({ response, status: 'responded', responded_at: respondedAt })
        .eq('id', contactId)
        .select('id, name, email, university, course, message, status, response, responded_at, created_at')
        .single();

      if (updateError) {
        console.error('❌ Reply email sent but contact response could not be saved:', updateError.message);
        return res.status(500).json({
          success: false,
          message: 'Email was sent, but the reply could not be saved. Check the query before sending again.',
        });
      }

      await logUserActivity(req, adminUser, 'contact_reply', profile.name, {
        contact_id: contactId,
        recipient: contact.email,
      });

      let notificationCreated = false;
      let notificationWarning = '';
      const { data: registeredUser, error: registeredUserError } = await supabaseAdmin
        .from('users')
        .select('id')
        .ilike('email', contact.email)
        .maybeSingle();

      if (registeredUserError) {
        console.error('❌ Contact reply sent but registered user lookup failed:', registeredUserError.message);
        notificationWarning = 'The reply email was sent, but the in-app notification could not be created.';
      } else if (registeredUser) {
        const { error: notificationError } = await supabaseAdmin
          .from('notifications')
          .insert({
            user_id: registeredUser.id,
            title: 'Reply to your query',
            message: response,
            email_sent: true,
          });

        if (notificationError) {
          console.error('❌ Contact reply sent but in-app notification failed:', notificationError.message);
          notificationWarning = 'The reply email was sent, but the in-app notification could not be created.';
        } else {
          notificationCreated = true;
        }
      }

      return res.json({
        success: true,
        contact: updatedContact,
        notificationCreated,
        notificationWarning,
      });
    } catch (error) {
      console.error('❌ Contact reply failed:', error.message);
      const status = ['Admin access required', 'Invalid token', 'Authorization token required'].includes(error.message) ? 403 : 500;
      return res.status(status).json({ success: false, message: error.message || 'Unable to send contact reply.' });
    }
  }
);

router.post('/admin/papers/list', async (req, res) => {
  try {
    await verifyAdmin(req);

    const { data, error } = await supabaseAdmin
      .from('papers')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return res.json({ success: true, papers: data || [] });
  } catch (error) {
    return res.status(403).json({ success: false, message: error.message || 'Unable to fetch papers' });
  }
});

router.get('/papers', requireAuth, async (req, res) => {
  try {
    const courseName = String(req.query.course || '').trim();
    if (!courseName) {
      return res.status(400).json({ success: false, message: 'Course is required' });
    }

    const { data, error } = await supabaseAdmin
      .from('papers')
      .select('*')
      .eq('course_name', courseName)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return res.json({ success: true, papers: data || [] });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Unable to fetch papers' });
  }
});

router.post('/admin/papers', async (req, res) => {
  try {
    await verifyAdmin(req);

    const { paper_id, paper_name, course_name, semester, year, google_drive_link } = req.body || {};
    const safeYear = normalizePaperYear(year);

    if (!paper_id || !paper_name || !course_name || !semester || !safeYear || !google_drive_link) {
      return res.status(400).json({ success: false, message: 'paper_id, paper_name, course_name, semester, year and google_drive_link are required' });
    }

    const paperPayload = {
      paper_id: String(paper_id).trim(),
      paper_name: String(paper_name).trim(),
      course_name: String(course_name).trim(),
      semester: String(semester).trim(),
      year: safeYear,
      google_drive_link: String(google_drive_link).trim(),
      created_at: new Date().toISOString(),
    };

    let paperUrl;
    try {
      paperUrl = new URL(paperPayload.google_drive_link);
    } catch {
      return res.status(400).json({ success: false, message: 'Enter a valid Google Drive link.' });
    }

    if (paperUrl.protocol !== 'https:' || !['drive.google.com', 'docs.google.com'].includes(paperUrl.hostname)) {
      return res.status(400).json({ success: false, message: 'Paper links must use Google Drive.' });
    }

    const { data, error } = await supabaseAdmin
      .from('papers')
      .insert([paperPayload])
      .select()
      .single();

    if (error) {
      if (error.message.includes('does not exist') || error.code === '42P01') {
        return res.status(500).json({ success: false, message: 'Create the papers table in Supabase before using this feature.' });
      }
      throw error;
    }

    let notificationResult;
    try {
      notificationResult = await sendPaperUploadNotifications(data);
    } catch (notificationError) {
      console.error('❌ Paper saved but notifications failed:', notificationError.message);
      notificationResult = {
        notificationsCreated: 0,
        emailsSent: 0,
        emailsFailed: 0,
        notificationWarning: 'Paper saved, but notifications could not be sent.',
      };
    }

    return res.status(201).json({
      success: true,
      message: 'Paper saved successfully',
      paper: data,
      ...notificationResult,
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || 'Unable to save paper' });
  }
});

router.post('/admin/reset-password', async (req, res) => {
  try {
    const adminSession = await verifyAdmin(req);
    const { userId, newPassword } = req.body || {};

    if (!userId || !newPassword || String(newPassword).trim().length < 6) {
      return res.status(400).json({ success: false, message: 'A valid user and password of at least 6 characters are required.' });
    }

    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: String(newPassword).trim(),
    });

    if (error) {
      throw error;
    }

    try {
      const { error: logError } = await supabaseAdmin.from('user_logs').insert([
        {
          user_id: userId,
          user_email: adminSession.profile.email,
          name: adminSession.profile.name || 'Admin',
          ip_address: req.ip || req.socket.remoteAddress || null,
          action: 'password_reset',
          details: JSON.stringify({ reset_for_user_id: userId, reset_by: adminSession.user.email }),
          created_at: new Date().toISOString(),
        },
      ]);

      if (logError) {
        console.error('❌ Password reset log failed:', logError.message);
      }
    } catch (logError) {
      console.error('❌ Password reset log failed:', logError.message);
    }

    return res.json({ success: true, message: 'Password reset successfully' });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || 'Password reset failed' });
  }
});

export default router;