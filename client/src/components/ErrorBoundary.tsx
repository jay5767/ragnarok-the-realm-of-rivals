import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

const CHUNK_RELOAD_KEY = "ragnarok-chunk-reload-at";

function isChunkLoadError(msg: string): boolean {
  return /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(
    msg
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
    const msg = error?.message || "";
    if (isChunkLoadError(msg)) {
      const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
      if (Date.now() - last > 15_000) {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
        window.location.reload();
      }
    }
  }

  handleRetry = () => {
    if (isChunkLoadError(this.state.message)) {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, message: "" });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="ctp-container py-10">
        <div className="ctp-card max-w-lg mx-auto text-center space-y-4">
          <h2 className="text-lg font-bold">
            {this.props.fallbackTitle ?? "Something went wrong"}
          </h2>
          <p className="text-xs text-[var(--muted)] break-words">
            {this.state.message}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={this.handleRetry} className="ctp-btn-primary">
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.assign("/")}
              className="ctp-btn-secondary"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
