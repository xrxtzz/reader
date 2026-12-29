import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from './ui';

interface RouteErrorBoundaryProps {
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  error: Error | null;
}

export default class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Route render failed', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorState
          title="页面无法显示"
          description={this.state.error.message || '当前页面渲染失败。'}
          action={(
            <button type="button" className="button button-primary" onClick={() => this.setState({ error: null })}>
              重试
            </button>
          )}
        />
      );
    }

    return this.props.children;
  }
}
