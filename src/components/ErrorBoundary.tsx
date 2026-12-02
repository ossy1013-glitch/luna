import { Component, type ErrorInfo, type ReactNode } from 'react';
import { LunaLogo } from './LunaLogo';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected application error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('LUNA AI Boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let readableMessage = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          readableMessage = `${parsed.error} (${parsed.operationType || 'operation'} on ${parsed.path || 'workspace'})`;
        }
      } catch {
        // non-JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F7F7F9] dark:bg-[#121215] p-6 text-[#14131A] dark:text-[#F2F2F6]">
          <div className="max-w-md w-full rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-6 space-y-4 shadow-sm">
            <LunaLogo size={28} />
            <h2 className="font-display text-lg font-semibold">Workspace Recovery</h2>
            <p className="text-sm text-[#666474] dark:text-[#9492A2] break-words">{readableMessage}</p>
            <button
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 rounded-xl bg-[#7C52DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 transition-opacity duration-150"
            >
              Reload LUNA AI
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
