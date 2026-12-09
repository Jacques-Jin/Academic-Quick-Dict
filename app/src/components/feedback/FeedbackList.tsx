import type { FeedbackRecord } from '../../types';

export interface FeedbackListProps {
  records: FeedbackRecord[];
  malformed: number;
}

function shortTime(time: string): string {
  const parsed = new Date(time);
  if (Number.isNaN(parsed.getTime())) return time;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(
    parsed.getHours(),
  )}:${pad(parsed.getMinutes())}`;
}

export function FeedbackList({ records, malformed }: FeedbackListProps) {
  if (records.length === 0 && malformed === 0) {
    return <div className="feedback-empty">还没有反馈记录</div>;
  }

  return (
    <div className="feedback-list">
      {malformed > 0 ? (
        <div className="notice-band" role="note">
          有 {malformed} 行无法解析，已跳过
        </div>
      ) : null}
      <ul className="feedback-list__rows">
        {records.map((record, index) => (
          <li key={`${record.time}:${index}`} className="feedback-row">
            <div className="feedback-row__head">
              <span className="feedback-row__type">{record.type}</span>
              <span className="feedback-row__time">{shortTime(record.time)}</span>
              <span className="feedback-row__version">v{record.version}</span>
            </div>
            <div className="feedback-row__source">
              {record.entry_id ? `词条 ${record.entry_id}` : '缺词反馈'}
              {record.pack_id ? ` · 词库 ${record.pack_id}` : ''}
              {record.pack_hash ? ` · 指纹 ${record.pack_hash.slice(0, 12)}` : ''}
            </div>
            {record.note ? <div className="feedback-row__note">{record.note}</div> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
