import type { SearchMode } from '../../types';
import type { ModeHint } from '../../modules/search/normalize';

const MODES: { value: SearchMode; label: string }[] = [
  { value: 'auto', label: '自动' },
  { value: 'en', label: '英文' },
  { value: 'pinyin', label: '拼音' },
  { value: 'acronym', label: '缩写' },
];

const HINT_LABEL: Record<ModeHint, string> = {
  auto: '检测：等待输入',
  en: '检测：英文词形',
  pinyin: '检测：拼音',
  acronym: '检测：首字母缩写',
  unknown: '无法自动识别，请手动选择模式',
};

export interface ModeChipsProps {
  mode: SearchMode;
  hint: ModeHint;
  onChange: (mode: SearchMode) => void;
}

/** 模式行：自动识别结果 + 手动切换 chips；识别失败时亮橙提示，不弹错（PRD 3.2） */
export function ModeChips({ mode, hint, onChange }: ModeChipsProps) {
  const warn = hint === 'unknown';

  return (
    <div className="mode-row">
      <span className="mode-row__hint" data-hint={hint}>
        {HINT_LABEL[hint]}
      </span>
      {MODES.map((item) => (
        <button
          key={item.value}
          type="button"
          className={`mode-chip${mode === item.value ? ' mode-chip--active' : ''}${warn ? ' mode-chip--warn' : ''}`}
          aria-pressed={mode === item.value}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
