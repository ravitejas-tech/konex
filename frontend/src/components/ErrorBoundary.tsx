import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react';

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Scoutr UI Render Error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
          <div className="surface p-8 max-w-md w-full rounded-2xl border border-destructive/30 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
              <AlertTriangle size={24} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">Something went wrong</h2>
              <p className="text-xs text-muted-foreground mt-1">
                An unexpected render error occurred while displaying this page.
              </p>
            </div>
            {this.state.error && (
              <div className="p-3 bg-muted/50 rounded-lg border border-border text-left font-mono text-[11px] text-destructive overflow-x-auto max-h-32">
                {this.state.error.message}
              </div>
            )}
            <div className="flex gap-2 justify-center pt-2">
              <a
                href="/proposals"
                className="px-4 py-2 text-xs font-semibold border border-border rounded-xl hover:bg-muted inline-flex items-center gap-1.5"
              >
                <ArrowLeft size={14} /> Back to Proposals
              </a>
              <button
                onClick={() => window.location.reload()}
                className="button-primary px-4 py-2 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
              >
                <RefreshCw size={14} /> Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
