import type { ScanHit } from '../../types';

export type HitSort = 'doc' | 'page' | 'count';

export interface HitGroup {
  key: string;
  title: string;
  /** 按页码排序时同一组里可能混着多篇文献，行内要显示文献名 */
  mixed: boolean;
  hits: ScanHit[];
}

function byPageThenOffset(a: ScanHit, b: ScanHit): number {
  return a.page - b.page || a.offset - b.offset;
}

function byDocThenPage(a: ScanHit, b: ScanHit): number {
  return a.doc.localeCompare(b.doc) || byPageThenOffset(a, b);
}

/**
 * 出处结果排序与分组（PRD 5.3：按文献分组展示；按页码/命中数排序）。
 * - doc：按文献名分组，组内按页码
 * - count：按文献分组，命中多的排前面
 * - page：按页码分组，跨文献混排
 */
export function sortHits(hits: ScanHit[], by: HitSort): HitGroup[] {
  if (by === 'page') {
    const pages = new Map<number, ScanHit[]>();
    for (const hit of hits) {
      const list = pages.get(hit.page);
      if (list) list.push(hit);
      else pages.set(hit.page, [hit]);
    }
    return [...pages.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([page, list]) => ({
        key: `page-${page}`,
        title: `第 ${page} 页`,
        mixed: true,
        hits: list.sort(byDocThenPage),
      }));
  }

  const docs = new Map<string, ScanHit[]>();
  for (const hit of hits) {
    const list = docs.get(hit.doc);
    if (list) list.push(hit);
    else docs.set(hit.doc, [hit]);
  }

  const groups = [...docs.entries()].map(([doc, list]) => ({
    key: doc,
    title: doc,
    mixed: false,
    hits: list.sort(byPageThenOffset),
  }));

  if (by === 'count') {
    return groups.sort((a, b) => b.hits.length - a.hits.length || a.title.localeCompare(b.title));
  }
  return groups.sort((a, b) => a.title.localeCompare(b.title));
}

/** 文献名取最后一段，用于窄屏与按页码分组时展示 */
export function docLabel(doc: string): string {
  const parts = doc.split('/');
  return parts[parts.length - 1] ?? doc;
}
