import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User as UserIcon,
  X,
} from 'lucide-react';
import { LunaLogo } from './LunaLogo';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  formatGoogleAuthError,
  loginWithEmail,
  registerWithEmail,
  resetPassword,
  signInWithGoogle,
} from '../lib/firebase';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

function formatEmailAuthError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : fallback;
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is disabled in Firebase Console (Authentication → Sign-in method → Email/Password). Use Continue with Google, or enable Email/Password in Firebase Console.';
  }
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
    return 'Incorrect email or password. Double-check your credentials or reset your password.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Switch to Sign in instead.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters long.';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return msg;
}

export function AuthModal({ open, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (!open) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, [open, onClose]);

  if (!open) return null;

  const switchMode = (nextMode: 'login' | 'register' | 'reset') => {
    setMode(nextMode);
    setError('');
    setInfo('');
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      await signInWithGoogle();
      onClose();
    } catch (err) {
      setError(formatGoogleAuthError(err, 'Google sign-in failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (mode === 'reset') {
        await resetPassword(email);
        setInfo('Password reset link sent. Check your inbox.');
      } else if (mode === 'register') {
        await registerWithEmail(email, password, displayName);
        setInfo('Account created! Check your inbox for a verification email to activate cloud sync.');
      } else {
        await loginWithEmail(email, password);
        onClose();
      }
    } catch (err) {
      setError(formatEmailAuthError(err, 'Authentication failed.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-6 shadow-2xl relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 end-4 p-2 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:bg-[#F1F0F6] dark:hover:bg-[#202027] transition-colors duration-150"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-5">
          <LunaLogo size={28} />
          <h2 className="mt-4 font-display text-xl font-semibold text-[#14131A] dark:text-[#F2F2F6]">
            {mode === 'login'
              ? 'Sign in to LUNA AI'
              : mode === 'register'
                ? 'Create your account'
                : 'Reset password'}
          </h2>
          <p className="mt-1 text-sm text-[#666474] dark:text-[#9492A2]">
            Sync conversations, documents, and workspaces across devices.
          </p>
        </div>

        <GoogleSignInButton
          onClick={handleGoogle}
          disabled={loading}
          fullWidth
          label="Continue with Google"
        />

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#E6E5EE] dark:bg-[#2A2A34]" />
          <span className="text-xs text-[#666474] dark:text-[#9492A2]">or continue with email</span>
          <div className="h-px flex-1 bg-[#E6E5EE] dark:bg-[#2A2A34]" />
        </div>

        {mode !== 'reset' && (
          <div className="grid grid-cols-2 gap-1 p-1 mb-4 rounded-xl bg-[#F7F7F9] dark:bg-[#121215] border border-[#E6E5EE] dark:border-[#2A2A34]">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-1.5 rounded-[10px] text-xs font-medium transition-colors duration-150 ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#202027] text-[#14131A] dark:text-[#F2F2F6] shadow-2xs'
                  : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-1.5 rounded-[10px] text-xs font-medium transition-colors duration-150 ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#202027] text-[#14131A] dark:text-[#F2F2F6] shadow-2xs'
                  : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
              }`}
            >
              Create account
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 absolute start-3 top-3 text-[#666474] dark:text-[#9492A2]" />
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Mercer"
                  className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-sm text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
              Email address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute start-3 top-3 text-[#666474] dark:text-[#9492A2]" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-sm text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-[#666474] dark:text-[#9492A2]">
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs text-[#666474] dark:text-[#9492A2] hover:text-[#7C52DC] dark:hover:text-[#B69BFF]"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 absolute start-3 top-3 text-[#666474] dark:text-[#9492A2]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full ps-9 pe-10 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#202027] text-sm text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute end-2.5 top-2.5 p-1 rounded-md text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-2.5 leading-relaxed">
              {error}
            </p>
          )}
          {info && (
            <div className="flex items-start justify-between gap-2 text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{info}</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 font-semibold underline"
              >
                Done
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#7C52DC] hover:bg-[#6B42CB] dark:bg-[#9670F5] dark:hover:bg-[#A483F8] text-white text-sm font-medium transition-colors duration-150 disabled:opacity-50"
          >
            <span>
              {loading
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Continue with Email'
                  : mode === 'register'
                    ? 'Create Account'
                    : 'Send Reset Link'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        {mode === 'reset' && (
          <div className="mt-4 text-center text-xs text-[#666474] dark:text-[#9492A2]">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="hover:text-[#7C52DC] dark:hover:text-[#B69BFF]"
            >
              Back to sign in
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
