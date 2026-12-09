// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../src/components/shell/ErrorBoundary';

function Boom({ message }: { message: string }): never {
  throw new Error(message);
}

describe('渲染异常兜底', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('没有异常时原样渲染子树', () => {
    render(
      <ErrorBoundary>
        <p>正常内容</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('正常内容')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('子树抛错时给原因与「重新加载」，不白屏', () => {
    render(
      <ErrorBoundary>
        <Boom message="分片读取失败" />
      </ErrorBoundary>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('界面出错了');
    expect(alert).toHaveTextContent('分片读取失败');
    expect(screen.getByRole('button', { name: '重新加载' })).toBeInTheDocument();
  });

  it('点「重新加载」走注入的行为', async () => {
    const onReload = vi.fn();
    const user = userEvent.setup();
    render(
      <ErrorBoundary onReload={onReload}>
        <Boom message="炸了" />
      </ErrorBoundary>,
    );
    await user.click(screen.getByRole('button', { name: '重新加载' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('非 Error 抛出的值也能显示', () => {
    function ThrowString(): never {
      throw '字符串异常';
    }
    render(
      <ErrorBoundary>
        <ThrowString />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('未知错误');
  });

  it('main.tsx 把整个应用包在 ErrorBoundary 里', () => {
    const main = readFileSync(resolve(__dirname, '../src/main.tsx'), 'utf8');
    expect(main).toMatch(/<ErrorBoundary>/);
    expect(main).toMatch(/<\/ErrorBoundary>/);
    expect(main.indexOf('<ErrorBoundary>')).toBeLessThan(main.indexOf('<App />'));
  });
});
