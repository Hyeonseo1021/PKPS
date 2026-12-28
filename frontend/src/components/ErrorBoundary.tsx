import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 bg-base text-white flex flex-col items-center justify-center p-10 z-[9999]">
          <h1 className="text-3xl mb-4 text-danger">화면에 문제가 생겼어요</h1>
          <p className="mb-6 text-white/70">새로 고치면 대부분 다시 열려요. 저장한 기록은 그대로 있어요.</p>
          <pre className="bg-panel p-4 rounded-xl text-sm text-white/70 text-left overflow-auto max-w-full">
            {this.state.error?.toString()}
          </pre>
          <button
            className="mt-6 rounded-xl bg-hologram-cyan px-6 py-2.5 text-black hover:bg-white"
            onClick={() => window.location.reload()}
          >
            새로 고침
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
