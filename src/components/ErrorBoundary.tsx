import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Application error boundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F8F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#DCE3DF] rounded-2xl p-6 text-center space-y-4">
            <h2 className="text-xl font-bold text-[#14201B]">Something went wrong</h2>
            <p className="text-sm text-[#52635B] break-words">
              Please reload the page to restore your session safely.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] transition-colors"
            >
              Reload CARwaan
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
