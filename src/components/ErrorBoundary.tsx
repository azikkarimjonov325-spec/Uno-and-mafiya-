import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen hub-backdrop flex items-center justify-center p-6 text-[#F4F0FA]">
          <div className="max-w-md w-full bg-[#1B132B] border border-white/10 rounded-2xl p-6 space-y-4">
            <h2 className="text-xl font-semibold text-[#F2CE5B]">Something went wrong</h2>
            <p className="text-sm text-[#CFC7DC] break-words">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-xl bg-[#D4AF37] text-[#110B1B] font-semibold text-sm hover:bg-[#F2CE5B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
