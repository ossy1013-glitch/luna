import { useState, type FormEvent } from 'react';
import { X, Mail, Lock, User as UserIcon, ArrowRight, CheckCircle2 } from 'lucide-react';
import { LunaLogo } from './LunaLogo';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  loginWithEmail,
  registerWithEmail,
  resetPassword,
  signInWithGoogle,
} from '../lib/firebase';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

export function AuthModal({ open, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  if (!open) return null;

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      await signInWithGoogle();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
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
        setInfo('Account created and verification email sent. Please verify your email to sync across devices.');
      } else {
        await loginWithEmail(email, password);
        onClose();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication error.';
      if (msg.includes('auth/operation-not-allowed')) {
        setError('Email/Password sign-in is not yet enabled in Firebase Console > Authentication > Sign-in method. Use Google Sign-In for instant access, or enable Email/Password in Firebase Console.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-6 shadow-2xl relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 end-4 p-2 rounded-lg text-[#777386] dark:text-[#92909F] hover:bg-[#F1EFF6] dark:hover:bg-[#191922] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-6">
          <LunaLogo size={32} />
          <h2 className="mt-4 font-display text-xl font-semibold text-[#17151F] dark:text-[#F7F6FA]">
            {mode === 'login' ? 'Sign in to LUNA AI' : mode === 'register' ? 'Create your account' : 'Recover password'}
          </h2>
          <p className="mt-1 text-sm text-[#777386] dark:text-[#92909F]">
            Sync conversations, code projects, documents, and decks across devices.
          </p>
        </div>

        <GoogleSignInButton onClick={handleGoogle} disabled={loading} fullWidth />

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#E4E1EE] dark:bg-[#292936]" />
          <span className="text-xs text-[#777386] dark:text-[#92909F]">or with email</span>
          <div className="h-px flex-1 bg-[#E4E1EE] dark:bg-[#292936]" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">Full Name</label>
              <div className="relative">
                <UserIcon className="w-4 h-4 absolute start-3 top-3 text-[#777386] dark:text-[#92909F]" />
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Mercer"
                  className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm text-[#17151F] dark:text-[#F7F6FA] focus:outline-none focus:border-[#8057DC] dark:focus:border-[#9670F5]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute start-3 top-3 text-[#777386] dark:text-[#92909F]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm text-[#17151F] dark:text-[#F7F6FA] focus:outline-none focus:border-[#8057DC] dark:focus:border-[#9670F5]"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute start-3 top-3 text-[#777386] dark:text-[#92909F]" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm text-[#17151F] dark:text-[#F7F6FA] focus:outline-none focus:border-[#8057DC] dark:focus:border-[#9670F5]"
                />
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-2.5">{error}</p>
          )}
          {info && (
            <div className="flex items-start gap-2 text-xs text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            <span>
              {loading
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Account'
                    : 'Send Reset Link'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-[#777386] dark:text-[#92909F]">
          {mode === 'login' ? (
            <>
              <button type="button" onClick={() => setMode('register')} className="hover:text-[#8057DC] dark:hover:text-[#B8A0FF]">
                Create an account
              </button>
              <button type="button" onClick={() => setMode('reset')} className="hover:text-[#8057DC] dark:hover:text-[#B8A0FF]">
                Forgot password?
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setMode('login')} className="hover:text-[#8057DC] dark:hover:text-[#B8A0FF]">
              Back to sign in
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
