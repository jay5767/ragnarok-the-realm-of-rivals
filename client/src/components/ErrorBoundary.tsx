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
  }

  handleRetry = () => {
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
