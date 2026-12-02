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
        <div className="fixed inset-0 bg-red-900/90 text-white flex flex-col items-center justify-center p-10 z-[9999]">
          <h1 className="text-3xl font-bold mb-4">CRITICAL SYSTEM FAILURE</h1>
          <p className="text-xl mb-4">리액트 컴포넌트 렌더링 중 오류가 발생했습니다.</p>
          <pre className="bg-black/50 p-4 rounded text-left overflow-auto max-w-full">
            {this.state.error?.toString()}
          </pre>
          <button
            className="mt-6 px-6 py-2 bg-white text-black font-bold"
            onClick={() => window.location.reload()}
          >
            REBOOT SYSTEM (새로고침)
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
