import type { Entry } from '../../types';
import { RelatedChips } from './RelatedChips';
import { SourceBadge } from './SourceBadge';

export interface EntryBodyProps {
  entry: Entry;
  packName: string;
  academic: boolean;
  onRelated: (term: string) => void;
}

/** 词条正文：词头、来源、学科、释义、示例、关联词（抽屉与整页详情共用） */
export function EntryBody({ entry, packName, academic, onRelated }: EntryBodyProps) {
  return (
    <div className="entry-body">
      {academic ? null : (
        <div className="notice-band" role="note">
          学术词库未收录，以下为该词通用释义
        </div>
      )}

      <div className="drawer__header">
        <div>
          <h2 className="drawer__term">{entry.term}</h2>
          {entry.phonetic ? <div className="drawer__phonetic">{entry.phonetic}</div> : null}
          {entry.term_zh ? <div className="drawer__zh">{entry.term_zh}</div> : null}
          <SourceBadge packName={packName} academic={academic} />
        </div>
      </div>

      {entry.fields.length > 0 ? (
        <section className="drawer__section">
          <div className="drawer__section-title">学科</div>
          <div className="drawer__chips">
            {entry.fields.map((field) => (
              <span key={field} className="field-chip">
                {field}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {entry.definitions.length > 0 ? (
        <section className="drawer__section">
          <div className="drawer__section-title">释义</div>
          <ol className="drawer__list">
            {entry.definitions.map((definition) => (
              <li key={definition}>{definition}</li>
            ))}
          </ol>
        </section>
      ) : null}

      {entry.examples.length > 0 ? (
        <section className="drawer__section">
          <div className="drawer__section-title">示例</div>
          <ul className="drawer__list drawer__list--plain">
            {entry.examples.map((example) => (
              <li key={example}>{example}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <RelatedChips title="关联词" items={entry.related} onPick={onRelated} />
      <RelatedChips title="近义词" items={entry.synonyms} onPick={onRelated} />

      {entry.highlight ? null : (
        <p className="drawer__footnote">该词条不参与取词高亮</p>
      )}
    </div>
  );
}
