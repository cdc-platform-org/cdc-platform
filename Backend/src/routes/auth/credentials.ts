/**
 * E-mail + password accounts: register, login, delete account (60-day
 * grace period), e-mail verification and password reset.
 */
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import {
  registerSchema,
  loginSchema,
  deleteAccountSchema,
  verifyEmailSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../../schemas/authSchemas';
import { authenticate, optionalAuthenticate } from '../../middleware/auth';
import { sendVerificationEmail, sendPasswordResetEmail } from '../../services/integrations/emailService';
import { requestUpdatesConfirmation } from '../../services/updateNotifications/confirmation';
import { forgetCachedRevocation, revocationUpdate } from '../../services/account/sessionRevocation';
import {
  loginRateLimit,
  loginIpRateLimit,
  authRateLimit,
  hashResetToken,
  EMAIL_VERIFICATION_TOKEN_TTL_MS,
  signToken,
  trackLoginEvent,
  toUserResponse,
} from './shared';

const router = Router();

router.post('/register', authRateLimit, async (req, res) => {
  const result = registerSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ errors: result.error.issues });
  }

  const { name, email, password, phone, role, primaryIntent, emailUpdatesOptIn, locale } = result.data;
  const normalizedEmail = email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    return res.status(409).json({ message: 'Email already registered.' });
  }

  const hashed = await bcrypt.hash(password, 12);
  // Registration does not prove the person owns the address, so the account starts UNVERIFIED (security audit F3):
  // the mailed link below verifies it, and social sign-in on the same address (routes/auth/socialLink.ts) discards
  // what an unverified registration set up. Trials and other abuse-sensitive features already require a verified
  // address (services/marketplace/trialAbuseGuard.ts).
  const emailVerificationToken = crypto.randomBytes(32).toString('hex');
  let user;
  try {
    user = await prisma.user.create({
      data: {
        name,
        email: normalizedEmail,
        password: hashed,
        phone,
        role,
        primaryIntent,
        // registerSchema only ever grants Student or Client (see its comment) —
        // both are self-serve roles with no vetting step, so manual admin
        // approval (UserStatus's PENDING_APPROVAL default, reserved for
        // roles like Mentor that DO need vetting) would just be a pointless
        // wall between a normal signup and their dashboard.
        status: 'APPROVED',
        // Email verification is not required to sign in — see requireApproved in
        // middleware/auth.ts — but emailVerifiedAt stays null until the link is used.
        emailVerificationToken,
        emailVerificationTokenExpires: new Date(Date.now() + EMAIL_VERIFICATION_TOKEN_TTL_MS),
        // registerSchema.acceptedTerms is z.literal(true) — reaching this line
        // already guarantees explicit consent, so it's safe to timestamp now.
        termsAcceptedAt: new Date(),
        // News/updates are NEVER switched on here, even when the box was ticked: the address is not verified, so a
        // ticked box only sends a "please confirm" mail (double opt-in, below). Only update e-mails read this flag —
        // verification, password reset, receipts and certificates never do.
        emailUpdatesOptIn: false,
        emailUpdatesOptInAt: null,
        preferredLocale: locale,
      },
    });
  } catch (err: any) {
    // The findUnique check above is not atomic with this create — two
    // concurrent registrations for the same email (double-submit, or a
    // scripted duplicate) can both pass it before either writes. Without
    // this catch, the loser's P2002 reached the generic error handler and
    // returned an opaque 500 instead of the same clean 409 the check above
    // was meant to guarantee on this, the highest-traffic unauthenticated
    // write route in the app.
    if (err.code === 'P2002') {
      return res.status(409).json({ message: 'Email already registered.' });
    }
    throw err;
  }

  // Fire and forget, like forgot-password below: sendEmail catches its own provider failures, so a mail problem
  // never fails a registration (without RESEND_API_KEY the link is only logged — services/integrations/emailService.ts).
  sendVerificationEmail(user.email, emailVerificationToken);
  if (emailUpdatesOptIn) {
    // Fire and forget: the confirmation mail must never slow down or fail a registration (it never throws).
    void requestUpdatesConfirmation(user.id, locale).catch((err) => console.error('[auth/register] update confirmation:', err));
  }

  const token = await signToken(user);
  trackLoginEvent(user.id, req);

  res.status(201).json({
    token,
    user: toUserResponse(user),
  });
});

// Precomputed once at startup — a bcrypt hash of a value nobody's real
// password can equal by construction, used purely to keep a nonexistent-
// email login attempt's response time indistinguishable from a wrong-
// password one. Without this, /login only calls bcrypt.compare (a
// deliberately slow, tens-of-ms operation) on the email-exists branch,
// letting an attacker enumerate registered emails from response timing
// alone even though both branches return the identical error message.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomUUID(), 10);

router.post('/login', loginIpRateLimit, loginRateLimit, async (req, res) => {
  const result = loginSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ errors: result.error.issues });
  }

  const { email, password } = result.data;
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  const passwordMatch = await bcrypt.compare(password, user?.password ?? DUMMY_PASSWORD_HASH);
  if (!user || !passwordMatch) {
    return res.status(401).json({ message: 'Invalid credentials.' });
  }

  if (user.isBanned) {
    return res.status(403).json({ message: 'This account has been banned.' });
  }
  if (user.deletionRequestedAt) {
    return res.status(403).json({ message: 'This account has been deactivated.' });
  }

  const token = await signToken(user, user.sessionsRevokedAt?.getTime() ?? 0);
  trackLoginEvent(user.id, req);

  res.json({
    token,
    user: toUserResponse(user),
  });
});

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DELETION_GRACE_PERIOD_DAYS = 60;

// Soft-delete: deactivates the account immediately (blocked from login and
// requireApproved-gated actions — see middleware/auth.ts) and records when
// deletion was requested. There is no cron yet that hard-purges accounts
// after the 60-day window — this endpoint only marks the account, it does
// not itself schedule or perform the later permanent deletion.
router.post('/delete-account', authenticate, async (req, res) => {
  const result = deleteAccountSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ errors: result.error.issues });
  }

  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) {
    return res.status(401).json({ message: 'Account no longer exists.' });
  }
  if (user.deletionRequestedAt) {
    return res.status(400).json({ message: 'Account deletion has already been requested.' });
  }

  if (result.data.password) {
    const passwordMatch = await bcrypt.compare(result.data.password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ message: 'Incorrect password.' });
    }
  }
  // else: confirmText === 'DELETE', already validated by the schema's refine().

  const deletionRequestedAt = new Date();
  await prisma.user.update({
    where: { id: user.id },
    data: { deletionRequestedAt },
  });

  res.json({
    message: 'Your account has been deactivated and scheduled for deletion.',
    deletionRequestedAt,
    permanentDeletionAt: new Date(deletionRequestedAt.getTime() + DELETION_GRACE_PERIOD_DAYS * MS_PER_DAY),
  });
});

// Security audit F3, variant A: the mailed link proves the clicker reads the mailbox, but a stranger may have
// registered that address with a password they chose and still hold a session. Verifying from a bare link would
// therefore bless the stranger's account. So the link only verifies for a caller who is signed in AS the account the
// token belongs to (i.e. knows its password): the real owner, who does not, gets 401 LOGIN_REQUIRED, leaves the token
// untouched, and recovers the account through "forgot password" (which revokes every earlier session) or by signing
// in with a provider (routes/auth/socialLink.ts).
router.post('/verify-email', authRateLimit, optionalAuthenticate, async (req, res) => {
  const result = verifyEmailSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ errors: result.error.issues });
  }

  const user = await prisma.user.findUnique({ where: { emailVerificationToken: result.data.token } });
  if (!user) {
    return res.status(400).json({ message: 'Invalid or already-used verification link.' });
  }
  if (!user.emailVerificationTokenExpires || user.emailVerificationTokenExpires < new Date()) {
    return res.status(400).json({ message: 'This verification link has expired. Please request a new one.' });
  }
  if (req.user?.id !== user.id) {
    // 403 when a DIFFERENT account is signed in: the web client signs the user out on any 401, so a link opened in
    // someone else's session must not log them out.
    return res.status(req.user ? 403 : 401).json({ code: 'LOGIN_REQUIRED', message: 'Sign in to the account this link was sent for to confirm the e-mail.' });
  }

  // updateMany keeps a double click (or a concurrent social link that already verified the account) harmless.
  await prisma.user.updateMany({
    where: { id: user.id, emailVerificationToken: result.data.token },
    data: { emailVerifiedAt: new Date(), emailVerificationToken: null, emailVerificationTokenExpires: null },
  });
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });

  res.json({ message: 'Email verified successfully.', user: toUserResponse(updated) });
});

// Was previously unrated-limited despite every other credential-adjacent
// route in this file (register/forgot-password/reset-password/verify-email)
// using authRateLimit — an authenticated-but-unverified user could otherwise
// trigger unlimited verification emails to themselves.
router.post('/resend-verification', authenticate, authRateLimit, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) {
    return res.status(401).json({ message: 'Account no longer exists.' });
  }
  if (user.emailVerifiedAt) {
    return res.status(400).json({ message: 'Your email is already verified.' });
  }

  const emailVerificationToken = crypto.randomBytes(32).toString('hex');
  await prisma.user.update({
    where: { id: user.id },
    data: {
      emailVerificationToken,
      emailVerificationTokenExpires: new Date(Date.now() + EMAIL_VERIFICATION_TOKEN_TTL_MS),
    },
  });
  sendVerificationEmail(user.email, emailVerificationToken);

  res.json({ message: 'Verification email sent.' });
});

const PASSWORD_RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour — shorter than email verification since it grants account takeover, not just a status flag

router.post('/forgot-password', authRateLimit, async (req, res) => {
  const result = forgotPasswordSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ errors: result.error.issues });
  }

  try {
    const user = await prisma.user.findUnique({ where: { email: result.data.email.toLowerCase() } });
    // Deliberately always 200, whether or not the account exists — a
    // different response here would let anyone enumerate registered emails.
    if (!user || user.isBanned || user.deletionRequestedAt) {
      return res.json({ message: 'If an account exists for that email, a reset link has been sent.' });
    }

    const passwordResetToken = crypto.randomBytes(32).toString('hex');
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetToken: hashResetToken(passwordResetToken),
        passwordResetTokenExpires: new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS),
      },
    });
    // The raw (unhashed) token is what goes in the email link — only its hash
    // is ever stored, see hashResetToken() above. sendPasswordResetEmail is
    // fire-and-forget: it already catches its own Resend/network failures
    // internally and falls back to a console-logged link (see emailService.ts),
    // so it deliberately isn't awaited or wrapped here.
    sendPasswordResetEmail(user.email, passwordResetToken, result.data.lang ?? 'ka');

    res.json({ message: 'If an account exists for that email, a reset link has been sent.' });
  } catch (err) {
    // Never let a DB-layer failure surface as a bare unstyled 500 — log for
    // diagnostics and return a clean, user-facing message instead.
    console.error('[auth] forgot-password failed:', err);
    res.status(500).json({ message: 'პაროლის აღდგენის მოთხოვნა ვერ დამუშავდა. გთხოვთ სცადოთ მოგვიანებით.' });
  }
});

router.post('/reset-password', authRateLimit, async (req, res) => {
  const result = resetPasswordSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ errors: result.error.issues });
  }

  const user = await prisma.user.findUnique({ where: { passwordResetToken: hashResetToken(result.data.token) } });
  if (!user) {
    return res.status(400).json({ message: 'Invalid or already-used reset link.' });
  }
  if (!user.passwordResetTokenExpires || user.passwordResetTokenExpires < new Date()) {
    return res.status(400).json({ message: 'This reset link has expired. Please request a new one.' });
  }

  const hashed = await bcrypt.hash(result.data.password, 12);
  // A reset also ends every existing session (services/account/sessionRevocation.ts):
  // someone who knew the old password must not stay signed in with it.
  await prisma.user.update({
    where: { id: user.id },
    data: { password: hashed, passwordResetToken: null, passwordResetTokenExpires: null, ...revocationUpdate() },
  });
  forgetCachedRevocation(user.id);

  res.json({ message: 'Password reset successfully. You can now log in with your new password.' });
});

export default router;
