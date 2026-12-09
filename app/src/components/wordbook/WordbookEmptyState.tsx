import { Link } from 'react-router-dom';

export interface WordbookEmptyStateProps {
  filtered: boolean;
  onClearFilter?: () => void;
}

/** 生词本空态：没有生词时引导去词条页点星；筛选落空时给清空筛选 */
export function WordbookEmptyState({ filtered, onClearFilter }: WordbookEmptyStateProps) {
  if (filtered) {
    return (
      <div className="empty-state">
        <div className="empty-state__row">没有符合所选 tag 的生词</div>
        <div className="empty-state__row">
          <button type="button" className="ghost-button" onClick={onClearFilter}>
            清空筛选
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="empty-state">
      <div className="empty-state__row">从词条页点星加入生词本</div>
      <div className="empty-state__row">
        <Link className="ghost-button" to="/">
          去查词
        </Link>
      </div>
    </div>
  );
}
