import type { KeyboardEvent, RefObject } from 'react';
import { completionOf } from '../../modules/search/highlight';

export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  placeholder?: string;
  /** 建议列表是否展开，供读屏与样式使用 */
  expanded?: boolean;
  controls?: string;
  activeId?: string;
  /** 当前建议的完整词形；框内用灰字预览 Tab 回填后的内容 */
  completion?: string;
}

/** 搜索框：高 56 px 玻璃面板，左侧提示符，右侧 Tab 键帽（PRD 3.2） */
export function SearchBar({
  value,
  onChange,
  onKeyDown,
  inputRef,
  placeholder = '输入英文、拼音、拼音首字母或缩写',
  expanded = false,
  controls,
  activeId,
  completion = '',
}: SearchBarProps) {
  const { rest, whole } = completionOf(completion, value);

  return (
    <>
      <div className="search-bar">
        <span className="search-bar__prompt" aria-hidden="true">
          ❯
        </span>
        <div className="search-bar__field">
          {rest || whole ? (
            <span className="search-bar__ghost" aria-hidden="true" data-testid="search-ghost">
              {whole ? (
                <span className="search-bar__ghost-rest">{whole}</span>
              ) : (
                <>
                  <span className="search-bar__ghost-typed">{value}</span>
                  <span className="search-bar__ghost-rest">{rest}</span>
                </>
              )}
            </span>
          ) : null}
          <input
            ref={inputRef}
            className={`search-bar__input${whole ? ' search-bar__input--veiled' : ''}`}
            type="text"
            value={value}
            placeholder={placeholder}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            role="combobox"
            aria-expanded={expanded}
            aria-controls={controls}
            aria-activedescendant={activeId}
            aria-label="搜索词条"
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
        <span className="search-bar__keycap" aria-hidden="true">
          Tab
        </span>
      </div>
      <p className="search-bar__hint">↑↓ 切换 · Tab 回填 · Enter 打开 · Esc 关闭</p>
    </>
  );
}
