import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Off Shore UI error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-paper text-ink flex items-center justify-center p-6">
          <div className="max-w-lg w-full border border-line rounded-[6px] bg-surface p-6 space-y-3">
            <h1 className="text-base font-semibold text-ink">
              Off Shore Workbench could not render
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed">
              An unexpected error prevented the interface from loading. You can reset local cached state and reload.
            </p>
            <pre className="p-3 rounded-[4px] border border-line bg-paper font-mono text-xs text-brick overflow-x-auto whitespace-pre-wrap">
              {this.state.message}
            </pre>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-xs font-medium rounded-[4px] bg-slate-accent text-paper hover:opacity-90"
              >
                Reload page
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem('wakesar.cfg.v1');
                    localStorage.removeItem('wakesar.runs.v1');
                  } catch {
                    // ignore
                  }
                  window.location.reload();
                }}
                className="px-4 py-2 text-xs font-medium rounded-[4px] border border-line bg-paper text-ink hover:bg-surface-2"
              >
                Clear cached runs &amp; reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
