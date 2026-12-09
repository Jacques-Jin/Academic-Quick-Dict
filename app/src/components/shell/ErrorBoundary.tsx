import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** 兜底按钮的行为；默认整页重载。测试里可注入 */
  onReload?: () => void;
}

interface ErrorBoundaryState {
  message: string | null;
}

/** 渲染异常兜底：给原因与「重新加载」，不白屏 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { message: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { message: error instanceof Error ? error.message : '未知错误' };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('界面渲染失败', error, info.componentStack);
  }

  private reload = (): void => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.message === null) return this.props.children;

    return (
      <div className="app-main__column error-boundary" role="alert">
        <div className="no-result">
          <div className="no-result__title">界面出错了</div>
          <div className="no-result__actions">
            <span className="error-boundary__message">{this.state.message}</span>
            <button type="button" className="ghost-button" onClick={this.reload}>
              重新加载
            </button>
          </div>
        </div>
      </div>
    );
  }
}
