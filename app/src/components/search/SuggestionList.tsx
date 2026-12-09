import { splitMatch } from '../../modules/search/highlight';
import type { SearchHit } from '../../types';

export const SUGGESTION_LIST_ID = 'quickdict-suggestions';

export function suggestionId(index: number): string {
  return `${SUGGESTION_LIST_ID}-${index}`;
}

export interface SuggestionListProps {
  hits: SearchHit[];
  activeIndex: number;
  /** 已键入的内容：与它相同的部分在行内高亮 */
  query: string;
  onPick: (hit: SearchHit) => void;
}

/** 把一段文字按「与已键入内容相同的部分」高亮，不限于开头 */
function Highlighted({ value, query }: { value: string; query: string }) {
  return (
    <>
      {splitMatch(value, query).map((part, index) =>
        part.matched ? (
          <mark className="suggestion__match" key={index}>
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** 建议列表：最多 8 行，行 = 词条 + 缩写 + 音标 + 中文 + 学科 chip（PRD 3.2） */
export function SuggestionList({ hits, activeIndex, query, onPick }: SuggestionListProps) {
  if (hits.length === 0) return null;

  return (
    <ul className="suggestions" id={SUGGESTION_LIST_ID} role="listbox" aria-label="建议词条">
      {hits.map((hit, index) => {
        const active = index === activeIndex;
        return (
          <li
            key={hit.id}
            id={suggestionId(index)}
            className={`suggestion${active ? ' suggestion--active' : ''}`}
            role="option"
            aria-selected={active}
            onClick={() => onPick(hit)}
          >
            <span className="suggestion__index">{index + 1}</span>
            <span className="suggestion__main">
              <span className="suggestion__term">
                <Highlighted value={hit.term} query={query} />
              </span>
              {hit.acronym ? (
                <span className="suggestion__abbr">
                  <Highlighted value={hit.acronym.toUpperCase()} query={query} />
                </span>
              ) : null}
              {hit.phonetic ? <span className="suggestion__phonetic">{hit.phonetic}</span> : null}
              {hit.term_zh ? <span className="suggestion__zh">{hit.term_zh}</span> : null}
            </span>
            {hit.field ? <span className="field-chip">{hit.field}</span> : <span />}
          </li>
        );
      })}
    </ul>
  );
}
