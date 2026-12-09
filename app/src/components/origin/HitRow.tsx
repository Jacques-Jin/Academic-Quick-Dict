import { Link } from 'react-router-dom';
import { splitByTerm } from '../../lib/termFind';
import { docLabel } from '../../modules/origin/sortHits';
import type { ScanHit } from '../../types';

export interface HitRowProps {
  hit: ScanHit;
  /** 按页码分组时显示文献名 */
  showDoc?: boolean;
}

/** 一条出处：页码 + 原句（命中词高亮），点击打开阅读器对应页 */
export function HitRow({ hit, showDoc = false }: HitRowProps) {
  const to = `/reader?doc=${encodeURIComponent(hit.doc)}&page=${hit.page}&term=${encodeURIComponent(hit.term)}`;

  return (
    <Link className="hit-row" to={to}>
      <span className="hit-row__page">第 {hit.page} 页</span>
      {showDoc ? <span className="hit-row__doc">{docLabel(hit.doc)}</span> : null}
      <span className="hit-row__sentence">
        {splitByTerm(hit.sentence, hit.term).map((segment, index) =>
          segment.hit ? (
            <mark key={index} className="hit-row__mark">
              {segment.text}
            </mark>
          ) : (
            <span key={index}>{segment.text}</span>
          ),
        )}
      </span>
    </Link>
  );
}
