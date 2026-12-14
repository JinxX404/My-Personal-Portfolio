import React, { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import 'styles/admin-d.css';
import Sidebar from 'pages/admin-dashboard/components/Sidebar';
import Icon from 'components/AppIcon';
import { useTheme } from 'context/ThemeContext';
import { prefetchAdminPagesWhenIdle } from 'lib/routeChunks';

const AdminLayout = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { isDark, toggleTheme } = useTheme();

  useEffect(() => {
    prefetchAdminPagesWhenIdle();
  }, []);

  return (
    <div className="a-site">
      <div className="a-shell">
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 lg:hidden"
            style={{ background: 'color-mix(in srgb, var(--ink) 42%, transparent)' }}
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <div className="a-content-col">
          <div className="a-topbar lg:hidden">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="a-btn a-btn-ghost !px-2"
              aria-label="Open navigation"
              aria-expanded={sidebarOpen}
              aria-controls="admin-nav"
            >
              <Icon name="Menu" size={18} />
              <span>Menu</span>
            </button>
            <div className="flex items-center gap-3">
              <button type="button" onClick={toggleTheme} className="a-btn a-btn-ghost !px-2">
                {isDark ? 'Light' : 'Dark'}
              </button>
              <a href="/" target="_blank" rel="noreferrer" className="a-place">
                Site ↗
              </a>
            </div>
          </div>

          <main className="a-main">{children || <Outlet />}</main>
        </div>
      </div>
    </div>
  );
};

export default AdminLayout;
