import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react'

interface Props {
  children?: ReactNode
}

interface State {
  error: Error | null
}

export default class ErrorBoundary extends Component<Props, State> {
  public state: State = { error: null }

  public static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Konex UI render error:', error, errorInfo)
  }

  public render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex min-h-[70vh] items-center justify-center bg-background p-5">
        <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-card bg-card p-8 text-center shadow-clay">
          <span className="flex h-14 w-14 items-center justify-center rounded-[18px] bg-tone-rose text-tone-rose-ink shadow-tile">
            <AlertTriangle size={26} strokeWidth={2.2} aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-xl font-semibold">Something went wrong</h2>
            <p className="text-sm text-muted-foreground">This screen hit an error. Reloading usually fixes it.</p>
          </div>
          <p className="w-full overflow-x-auto rounded-control bg-muted p-3 text-left font-mono text-[12px] text-destructive shadow-well">
            {this.state.error.message}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <a href="/overview" className="inline-flex h-11 items-center gap-2 rounded-control bg-card px-4 text-sm font-extrabold shadow-clay-sm focus-ring">
              <ArrowLeft size={18} strokeWidth={2.2} aria-hidden="true" /> Overview
            </a>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-11 items-center gap-2 rounded-control bg-primary px-4 text-sm font-extrabold text-primary-foreground shadow-btn focus-ring"
            >
              <RefreshCw size={18} strokeWidth={2.2} aria-hidden="true" /> Reload
            </button>
          </div>
        </div>
      </div>
    )
  }
}
