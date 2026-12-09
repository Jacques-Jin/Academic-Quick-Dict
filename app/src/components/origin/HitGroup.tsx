import { docLabel, type HitGroup as HitGroupModel } from '../../modules/origin/sortHits';
import { HitRow } from './HitRow';

export interface HitGroupProps {
  group: HitGroupModel;
}

/** 一组出处：文献名（或页码）+ 该组命中数 */
export function HitGroup({ group }: HitGroupProps) {
  return (
    <section className="hit-group">
      <header className="hit-group__head">
        <span className="hit-group__title" title={group.title}>
          {group.mixed ? group.title : docLabel(group.title)}
        </span>
        <span className="hit-group__count">{group.hits.length} 处</span>
      </header>
      <div className="hit-group__rows">
        {group.hits.map((hit, index) => (
          <HitRow key={`${hit.doc}-${hit.page}-${hit.offset}-${index}`} hit={hit} showDoc={group.mixed} />
        ))}
      </div>
    </section>
  );
}
