import React, { useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import 'styles/admin-d.css';
import Sidebar from 'pages/admin-dashboard/components/Sidebar';
import Icon from 'components/AppIcon';
import { useTheme } from 'context/ThemeContext';
import { prefetchAdminPagesWhenIdle } from 'lib/routeChunks';

const AdminLayout = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { isDark, toggleTheme } = useTheme();
  const menuBtnRef = useRef(null);
  const drawerRef = useRef(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    prefetchAdminPagesWhenIdle();
  }, []);

  useEffect(() => {
    if (!sidebarOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        if (menuBtnRef.current?.isConnected) menuBtnRef.current.focus();
      }
      return undefined;
    }
    wasOpenRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusables = () => [...(drawerRef.current?.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) || [])].filter((el) => el.offsetParent !== null || el === document.activeElement);
    focusables()[0]?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sidebarOpen]);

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

        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} drawerRef={drawerRef} />

        <div className="a-content-col">
          <div className="a-topbar lg:hidden">
            <button
              ref={menuBtnRef}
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
