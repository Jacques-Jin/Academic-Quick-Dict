import { useLocation, useNavigate } from 'react-router-dom';
import { isNavActive, NAV_ITEMS } from './navItems';

/** 左侧 Dock 64 px：选中项左缘亮线（PRD 2.2） */
export function Dock() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <nav className="dock" aria-label="主导航">
      {NAV_ITEMS.map((item) => {
        const active = isNavActive(location.pathname, item.path);
        return (
          <button
            key={item.key}
            type="button"
            className={`dock__item${active ? ' dock__item--active' : ''}`}
            aria-current={active ? 'page' : undefined}
            title={item.label}
            onClick={() => navigate(item.path)}
          >
            {item.key}
          </button>
        );
      })}
    </nav>
  );
}
