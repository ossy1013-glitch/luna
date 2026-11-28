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
        <div className="min-h-screen flex items-center justify-center bg-[#FAF9FC] dark:bg-[#09090D] p-6 text-[#17151F] dark:text-[#F7F6FA]">
          <div className="max-w-md w-full rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-6 space-y-4">
            <LunaLogo size={32} />
            <h2 className="font-display text-lg font-semibold">Workspace Recovery</h2>
            <p className="text-sm text-[#777386] dark:text-[#92909F] break-words">{readableMessage}</p>
            <button
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 transition-opacity"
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
