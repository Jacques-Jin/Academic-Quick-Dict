/** 语料根目录列表的归一与包含关系检测；前后端共用，不依赖 node:path */

export interface RootOverlap {
  /** 包含别人的根目录 */
  parent: string;
  /** 被包含的根目录：等于 parent，或位于 parent 之内 */
  child: string;
  /** 两个目录其实是同一个（只有大小写或分隔符不同） */
  duplicate: boolean;
}

/** 统一分隔符、去掉首尾空白与结尾斜杠；保留原大小写用于展示 */
export function normalizeRootPath(raw: string): string {
  const trimmed = raw.trim().replace(/\\/g, '/');
  const collapsed = trimmed.replace(/\/{2,}/g, '/');
  if (collapsed.length <= 1) return collapsed;
  // 盘符根目录（C:\ 或 C: → C:/）不能削成 C:，那会变成「当前目录」
  if (/^[A-Za-z]:\/?$/.test(collapsed)) return `${collapsed.slice(0, 2)}/`;
  return collapsed.replace(/\/+$/, '');
}

function keyOf(root: string): string {
  return normalizeRootPath(root).toLowerCase();
}

/** child 是否等于 parent，或位于 parent 之内（大小写不敏感，Windows 上必须如此） */
export function containsRoot(parent: string, child: string): boolean {
  const parentKey = keyOf(parent);
  const childKey = keyOf(child);
  if (childKey === parentKey) return true;
  return childKey.startsWith(parentKey.endsWith('/') ? parentKey : `${parentKey}/`);
}

/** 列表里互相包含（或重复）的每一对；还没填内容的空项不算 */
export function findRootOverlaps(roots: string[]): RootOverlap[] {
  const list = roots.filter((root) => normalizeRootPath(root) !== '');
  const overlaps: RootOverlap[] = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const [a, b] = [list[i], list[j]];
      if (containsRoot(a, b)) {
        overlaps.push({ parent: a, child: b, duplicate: keyOf(a) === keyOf(b) });
      } else if (containsRoot(b, a)) {
        overlaps.push({ parent: b, child: a, duplicate: false });
      }
    }
  }
  return overlaps;
}

/** 丢掉被别的根目录包含的项与重复项，保留最外层的那些 */
export function dropContainedRoots(roots: string[]): string[] {
  const list = roots.map(normalizeRootPath).filter((root) => root !== '');
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const root of list) {
    const key = keyOf(root);
    if (seen.has(key)) continue;
    const inside = list.some((other) => keyOf(other) !== key && containsRoot(other, root));
    if (inside) continue;
    seen.add(key);
    kept.push(root);
  }
  return kept;
}

/**
 * 读设置里的语料根目录列表；存的是 JSON 字符串数组。
 * 只有旧的单值 `scan_root` 时按单元素列表处理，早先存下的目录不会丢。
 */
export function parseRootsSetting(raw: string | undefined, legacy?: string): string[] {
  if (raw !== undefined) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is string => typeof item === 'string')
          .map(normalizeRootPath)
          .filter((root) => root !== '');
      }
    } catch {
      // 不是 JSON 就退回旧键
    }
  }
  const old = normalizeRootPath(legacy ?? '');
  return old === '' ? [] : [old];
}

/** 写设置用 */
export function serializeRootsSetting(roots: string[]): string {
  return JSON.stringify(roots.map(normalizeRootPath).filter((root) => root !== ''));
}
