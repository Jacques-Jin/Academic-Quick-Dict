import { useLocation, useNavigate } from 'react-router-dom';
import { isNavActive, NAV_ITEMS } from './navItems';

/** 平板底部标签栏 56 px，触控目标 ≥ 44 px（PRD 2.3） */
export function BottomTabs() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <nav className="bottom-tabs" aria-label="主导航">
      {NAV_ITEMS.map((item) => {
        const active = isNavActive(location.pathname, item.path);
        return (
          <button
            key={item.key}
            type="button"
            className={`bottom-tabs__item${active ? ' bottom-tabs__item--active' : ''}`}
            aria-current={active ? 'page' : undefined}
            onClick={() => navigate(item.path)}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
