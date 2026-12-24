import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scopeLabel?: string;
  onResetHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(
      `[ErrorBoundary${this.props.scopeLabel ? `:${this.props.scopeLabel}` : ''}]`,
      error,
      info.componentStack
    );
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
  };

  private handleReturnHome = (): void => {
    this.setState({ hasError: false });
    if (this.props.onResetHome) {
      this.props.onResetHome();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-[320px] flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-bold text-slate-900">
              حدث عطل مؤقت أثناء عرض هذه الصفحة
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              لا تقلق، بياناتك محفوظة بالكامل. يمكنك إعادة تحميل هذا القسم مباشرة أو العودة إلى
              الصفحة الرئيسية.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              إعادة المحاولة
            </button>
            {this.props.onResetHome && (
              <button
                type="button"
                onClick={this.handleReturnHome}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                <Home className="w-4 h-4" aria-hidden="true" />
                العودة للرئيسية
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
