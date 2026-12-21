import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@flickfusion/validation';
import { FlickFusionLogo } from '../components/brand/FlickFusionLogo';
import { useToast } from '../components/ui/toastContext';
import { apiClient } from '../lib/api';
import { useAuthStore } from '../store/authStore';

function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#0B0D17] px-4 py-10 text-[#F8FAFC]">
      <div className="pointer-events-none absolute top-10 h-72 w-72 rounded-full bg-[#8B5CF6]/12 blur-3xl" />

      <div className="relative mb-6 flex w-full max-w-md items-center justify-between">
        <Link to="/">
          <FlickFusionLogo size={38} showWordmark showTagline />
        </Link>
        <Link
          to="/onboarding"
          className="text-xs font-medium text-[#94A3B8] transition hover:text-[#F8FAFC]"
        >
          Tour
        </Link>
      </div>

      <div className="ff-glass relative w-full max-w-md rounded-2xl p-6 shadow-card sm:p-8">
        <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">{title}</h1>
        <p className="mt-1.5 text-sm text-[#94A3B8]">{subtitle}</p>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

function getPasswordStrength(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[a-z]/.test(pw)) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^a-zA-Z0-9]/.test(pw)) score++;
  return score;
}

export function LoginPage() {
  const navigate = useNavigate();
  const { setAuthUser, health } = useAuthStore();
  const { showToast } = useToast();

  const [emailOrUsername, setEmailOrUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const googleConfigured = health?.dependencies.googleOAuth === 'configured';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = loginSchema.safeParse({
      emailOrUsername,
      password,
      platform: 'WEB',
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Check your credentials');
      return;
    }

    setSubmitting(true);
    try {
      const session = await apiClient.auth.login(parsed.data);
      setAuthUser(session.user, session.sessionId);
      showToast({
        title: `Welcome back, ${session.user.profile.displayName}`,
        variant: 'success',
      });
      navigate('/');
    } catch (err) {
      const msg =
        err instanceof FlickFusionApiError ? err.message : 'Unable to reach FlickFusion API';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleNotice = () => {
    showToast({
      title: googleConfigured ? 'Google Sign-In' : 'Google OAuth Not Configured',
      description: googleConfigured
        ? 'Configure Google Identity Services client callback for your domain.'
        : 'Add GOOGLE_CLIENT_ID and VITE_GOOGLE_CLIENT_ID in .env to enable Google login.',
      variant: 'info',
    });
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to sync libraries, host watch parties, and chat with friends."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}

        <div>
          <label htmlFor="login-identifier" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            Email or Username
          </label>
          <input
            id="login-identifier"
            type="text"
            autoComplete="username"
            value={emailOrUsername}
            onChange={(e) => setEmailOrUsername(e.target.value)}
            placeholder="demo_host or alex@example.com"
            className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 transition focus:ring-[#8B5CF6]"
            required
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="login-password" className="text-xs font-medium text-[#94A3B8]">
              Password
            </label>
            <Link to="/forgot-password" className="text-xs font-medium text-[#A855F7] hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 pr-10 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 transition focus:ring-[#8B5CF6]"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#F8FAFC]"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95 disabled:opacity-60"
        >
          {submitting ? 'Signing in...' : 'Sign In'}
        </button>

        <div className="relative py-2">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-white/10" />
          </div>
          <div className="relative flex justify-center text-xs">
            <span className="bg-[#131625] px-2 text-[#64748B]">or continue with</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleGoogleNotice}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1C2033] py-2.5 text-sm font-semibold text-[#F8FAFC] ring-1 ring-white/10 transition hover:ring-[#8B5CF6]"
        >
          <span>Continue with Google</span>
          {!googleConfigured && (
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#94A3B8]">
              Setup optional
            </span>
          )}
        </button>

        <p className="pt-2 text-center text-xs text-[#94A3B8]">
          New to FlickFusion?{' '}
          <Link to="/register" className="font-semibold text-[#A855F7] hover:underline">
            Create an account
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const { setAuthUser } = useAuthStore();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = registerSchema.safeParse({
      email,
      username,
      displayName,
      password,
      platform: 'WEB',
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Please check your registration details');
      return;
    }

    setSubmitting(true);
    try {
      const session = await apiClient.auth.register(parsed.data);
      setAuthUser(session.user, session.sessionId);
      showToast({
        title: 'Account created',
        description: 'Verify your email to unlock all social features.',
        variant: 'success',
      });
      if (session.devEmailVerificationToken) {
        navigate(`/verify-email?token=${encodeURIComponent(session.devEmailVerificationToken)}`);
      } else {
        navigate('/verify-email');
      }
    } catch (err) {
      setErrorMsg(err instanceof FlickFusionApiError ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Join FlickFusion to stream personal media and host synchronized rooms."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}

        <div>
          <label htmlFor="reg-display" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            Display Name
          </label>
          <input
            id="reg-display"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Alex Rivera"
            className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
            required
          />
        </div>

        <div>
          <label htmlFor="reg-username" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            Username
          </label>
          <input
            id="reg-username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="alex_cinema"
            className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
            required
          />
        </div>

        <div>
          <label htmlFor="reg-email" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            Email Address
          </label>
          <input
            id="reg-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="alex@example.com"
            className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
            required
          />
        </div>

        <div>
          <label htmlFor="reg-password" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            Password
          </label>
          <div className="relative">
            <input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 8 chars, upper, lower & number"
              className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 pr-10 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#F8FAFC]"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {password && (
            <div className="mt-2 flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((bar) => (
                <div
                  key={bar}
                  className={`h-1.5 flex-1 rounded-full ${
                    strength >= bar
                      ? strength >= 4
                        ? 'bg-[#22C55E]'
                        : 'bg-[#8B5CF6]'
                      : 'bg-[#1C2033]'
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95 disabled:opacity-60"
        >
          {submitting ? 'Creating account...' : 'Create Account'}
        </button>

        <p className="pt-2 text-center text-xs text-[#94A3B8]">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#A855F7] hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, setAuthUser } = useAuthStore();
  const { showToast } = useToast();

  const [token, setToken] = useState(searchParams.get('token') ?? '');
  const [emailForResend, setEmailForResend] = useState(user?.email ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [verified, setVerified] = useState(Boolean(user?.emailVerified));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = verifyEmailSchema.safeParse({ token });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid verification token');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.auth.verifyEmail(parsed.data);
      setAuthUser(res.user);
      setVerified(true);
      showToast({ title: 'Email verified', variant: 'success' });
    } catch (err) {
      setErrorMsg(err instanceof FlickFusionApiError ? err.message : 'Verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!emailForResend) return;
    try {
      const res = await apiClient.auth.resendVerification({ email: emailForResend });
      if (res.devEmailVerificationToken) {
        setToken(res.devEmailVerificationToken);
      }
      showToast({
        title: 'Verification token generated',
        description: res.devEmailVerificationToken
          ? 'Dev mode auto-filled the verification token below.'
          : 'Check your inbox for the verification link.',
        variant: 'info',
      });
    } catch (err) {
      showToast({
        title: 'Resend failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Try again shortly.',
        variant: 'error',
      });
    }
  };

  return (
    <AuthLayout
      title="Verify your email"
      subtitle="Enter your verification token if SMTP email is enabled, or skip for now to start streaming."
    >
      {verified ? (
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#22C55E]/20 text-[#22C55E]">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <p className="text-sm text-[#F8FAFC]">Your email address is verified and active.</p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] py-2.5 text-sm font-semibold text-white"
          >
            Go to Home
          </button>
        </div>
      ) : (
        <form onSubmit={handleVerify} className="space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
              {errorMsg}
            </div>
          )}
          <div>
            <label htmlFor="verify-token" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
              Verification Token
            </label>
            <input
              id="verify-token"
              type="text"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste verification token"
              className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 font-mono text-xs text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
              required
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] py-2.5 text-sm font-semibold text-white"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{submitting ? 'Verifying...' : 'Verify Email'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate(user ? '/' : '/login')}
            className="w-full rounded-xl border border-white/15 bg-[#1C2033] py-2.5 text-sm font-semibold text-[#D8B4FE] transition hover:border-[#8B5CF6]"
          >
            Skip for now · Continue to FlickFusion
          </button>

          <div className="border-t border-white/10 pt-4">
            <label htmlFor="resend-email" className="mb-1.5 block text-xs text-[#94A3B8]">
              Need a fresh verification token?
            </label>
            <div className="flex gap-2">
              <input
                id="resend-email"
                type="email"
                value={emailForResend}
                onChange={(e) => setEmailForResend(e.target.value)}
                placeholder="you@example.com"
                className="flex-1 rounded-xl bg-[#1C2033] px-3 py-2 text-xs text-[#F8FAFC] outline-none ring-1 ring-white/10"
              />
              <button
                type="button"
                onClick={() => void handleResend()}
                className="rounded-xl bg-[#1C2033] px-3 py-2 text-xs font-semibold text-[#A855F7] ring-1 ring-white/10 hover:ring-[#8B5CF6]"
              >
                Resend
              </button>
            </div>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [devResetToken, setDevResetToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      showToast({
        title: 'Invalid email',
        description: parsed.error.issues[0]?.message,
        variant: 'error',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.auth.forgotPassword(parsed.data);
      if (res.devPasswordResetToken) {
        setDevResetToken(res.devPasswordResetToken);
      }
      showToast({
        title: 'Reset request processed',
        description: 'If an account matches that email, reset instructions are ready.',
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Request failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Unable to send reset request',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Forgot password"
      subtitle="Enter your email address to receive a password reset token."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="forgot-email" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            Account Email
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@example.com"
              className="w-full rounded-xl bg-[#1C2033] py-2.5 pl-10 pr-3.5 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
              required
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] py-2.5 text-sm font-semibold text-white"
        >
          {submitting ? 'Sending...' : 'Send Reset Token'}
        </button>

        {devResetToken && (
          <div className="rounded-xl border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 p-3 text-xs">
            <p className="font-semibold text-[#A855F7]">Development Reset Token</p>
            <p className="mt-1 break-all font-mono text-[#F8FAFC]">{devResetToken}</p>
            <button
              type="button"
              onClick={() => navigate(`/reset-password?token=${encodeURIComponent(devResetToken)}`)}
              className="mt-2 font-semibold text-[#EC4899] hover:underline"
            >
              Continue to Reset Password →
            </button>
          </div>
        )}

        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Sign In</span>
        </Link>
      </form>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [token, setToken] = useState(searchParams.get('token') ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = resetPasswordSchema.safeParse({ token, newPassword });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid reset payload');
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.auth.resetPassword(parsed.data);
      showToast({
        title: 'Password updated',
        description: 'All older sessions were revoked. Sign in with your new password.',
        variant: 'success',
      });
      navigate('/login');
    } catch (err) {
      setErrorMsg(err instanceof FlickFusionApiError ? err.message : 'Password reset failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Reset password"
      subtitle="Choose a strong new password. Existing sessions will be signed out."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}

        <div>
          <label htmlFor="reset-token" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            Reset Token
          </label>
          <input
            id="reset-token"
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste reset token"
            className="w-full rounded-xl bg-[#1C2033] px-3.5 py-2.5 font-mono text-xs text-[#F8FAFC] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
            required
          />
        </div>

        <div>
          <label htmlFor="reset-password" className="mb-1.5 block text-xs font-medium text-[#94A3B8]">
            New Password
          </label>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              id="reset-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min 8 chars, upper, lower & number"
              className="w-full rounded-xl bg-[#1C2033] py-2.5 pl-10 pr-3.5 text-sm text-[#F8FAFC] outline-none ring-1 ring-white/10 focus:ring-[#8B5CF6]"
              required
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] py-2.5 text-sm font-semibold text-white"
        >
          {submitting ? 'Updating...' : 'Reset Password'}
        </button>
      </form>
    </AuthLayout>
  );
}
