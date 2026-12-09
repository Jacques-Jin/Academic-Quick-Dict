export interface NavItem {
  key: string;
  label: string;
  path: string;
}

/** Dock 与底部标签栏共用的五个分区（PRD 2.2） */
export const NAV_ITEMS: NavItem[] = [
  { key: 'S', label: '搜索', path: '/' },
  { key: 'B', label: '生词本', path: '/wordbook' },
  { key: 'P', label: '词库', path: '/packs' },
  { key: 'F', label: '反馈', path: '/feedback' },
  { key: 'G', label: '设置', path: '/settings' },
];

export function isNavActive(pathname: string, path: string): boolean {
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
}
