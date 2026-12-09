import { useCallback, useState } from 'react';
import { GlowLine } from '../shell/GlowLine';
import { toast } from '../shell/Toast';
import { useGlowWait } from '../../hooks/useGlowWait';
import { httpFeedbackApi, type FeedbackApi } from '../../modules/feedback/feedbackApi';
import type { FeedbackQueue } from '../../modules/feedback/queue';
import type { Entry, FeedbackInput, FeedbackState, FeedbackType } from '../../types';

export const FEEDBACK_TYPES: FeedbackType[] = ['不够详细', '看不懂', '错误', '其他'];
export const NOTE_MAX = 2000;

export interface FeedbackFormProps {
  /** 词条反馈：自动带上词条 id、词库 id 与指纹 */
  entry?: Entry;
  /** 缺词反馈：没有词条，备注以 [缺词] <词> 开头 */
  missingTerm?: string;
  api?: FeedbackApi;
  /** 离线时提交进本机队列，联网后自动补写 */
  offline?: boolean;
  queue?: FeedbackQueue;
  /** 离线入队成功时给 null */
  onSubmitted?: (state: FeedbackState | null) => void;
  onCancel?: () => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '反馈提交失败';
}

export function FeedbackForm({
  entry,
  missingTerm,
  api = httpFeedbackApi,
  offline = false,
  queue,
  onSubmitted,
  onCancel,
}: FeedbackFormProps) {
  const [type, setType] = useState<FeedbackType>(entry ? '错误' : '其他');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const { active: glowing, run: runGlow } = useGlowWait();

  const submit = useCallback(async () => {
    const trimmed = note.trim();
    if (!missingTerm && trimmed === '') return;

    const input: FeedbackInput = {
      entry_id: entry?.id ?? '',
      pack_id: entry?.source.packId ?? '',
      pack_hash: entry?.source.packHash ?? '',
      type,
      note: missingTerm ? `[缺词] ${missingTerm}${trimmed ? `\n${trimmed}` : ''}` : trimmed,
    };

    setBusy(true);
    try {
      if (offline && queue) {
        await runGlow(queue.enqueue(input));
        setNote('');
        toast.show('已暂存到本机，联网后自动补写');
        onSubmitted?.(null);
        return;
      }
      const result = await runGlow(api.submit(input));
      setNote('');
      toast.show('已写入 feedback.jsonl');
      onSubmitted?.(result.state);
    } catch (error) {
      toast.show(messageOf(error), { tone: 'error', retry: () => void submit() });
    } finally {
      setBusy(false);
    }
  }, [api, entry, missingTerm, note, offline, onSubmitted, queue, runGlow, type]);

  const canSubmit = missingTerm ? !busy : note.trim() !== '' && !busy;

  return (
    <form
      className="feedback-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {glowing ? <GlowLine variant="sweep" /> : null}
      <div className="feedback-form__types" role="radiogroup" aria-label="反馈类型">
        {FEEDBACK_TYPES.map((item) => (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={type === item}
            className={type === item ? 'mode-chip mode-chip--active' : 'mode-chip'}
            onClick={() => setType(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <label className="feedback-form__note">
        <span>{missingTerm ? `缺词「${missingTerm}」的补充说明（可留空）` : '备注'}</span>
        <textarea
          value={note}
          maxLength={NOTE_MAX}
          rows={3}
          placeholder={missingTerm ? '例如：出现在哪篇文献里' : '说明哪里不对、缺什么'}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>

      <div className="feedback-form__foot">
        <span className="feedback-form__count">
          {note.length} / {NOTE_MAX}
        </span>
        {onCancel ? (
          <button type="button" className="ghost-button" onClick={onCancel}>
            取消
          </button>
        ) : null}
        <button type="submit" className="ghost-button" disabled={!canSubmit}>
          提交反馈
        </button>
      </div>
    </form>
  );
}
