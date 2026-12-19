import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from 'context/ThemeContext';
import { countNewMessages, MESSAGES_CHANGED_EVENT } from 'services/messagesService';
import { useAuth } from 'context/AuthContext';

const NAV_ITEMS = [
  { name: 'Overview', path: '/admin', exact: true },
  { name: 'Projects', path: '/admin/projects' },
  { name: 'Messages', path: '/admin/messages', hasBadge: true },
  { name: 'Skills', path: '/admin/skills' },
  { name: 'Services', path: '/admin/services' },
  { name: 'Analytics', path: '/admin/analytics' },
  { name: 'Settings', path: '/admin/settings' },
];

const Sidebar = ({ isOpen, onClose, drawerRef }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const handleSignOut = async () => {
    // Global scope (fix5): signing out revokes the session on every
    // device, so a stolen session elsewhere does not survive it.
    await signOut({ scope: 'global' });
    navigate('/login', { replace: true });
  };
  const [newMessages, setNewMessages] = useState(0);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      countNewMessages().then((count) => {
        if (active) setNewMessages(count);
      });
    };
    refresh();
    window.addEventListener(MESSAGES_CHANGED_EVENT, refresh);
    return () => {
      active = false;
      window.removeEventListener(MESSAGES_CHANGED_EVENT, refresh);
    };
  }, []);

  const isActive = (item) => {
    if (item.exact) return location.pathname === item.path;
    return location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
  };

  return (
    <aside
      ref={drawerRef}
      id="admin-nav"
      className={`a-rail ${isOpen ? 'is-open' : ''}`}
      role={isOpen ? 'dialog' : undefined}
      aria-modal={isOpen ? 'true' : undefined}
      aria-label="Admin navigation"
    >
      <div>
        <div className="a-rail-brand">
          <Link to="/admin" onClick={onClose} className="no-underline">
            <span className="a-cond text-lg block">Portfolio</span>
            <span className="a-mono text-[10px]">Admin CMS</span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="a-btn a-btn-ghost lg:hidden !p-1"
          >
            ✕
          </button>
        </div>

        <nav className="a-nav">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item);
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={onClose}
                className={`a-nav-link ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                <span>{item.name}</span>
                {item.hasBadge && newMessages > 0 && (
                  <span className="a-nav-count" aria-label={`${newMessages} new`}>
                    {newMessages}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="a-rail-foot">
        <button
          type="button"
          onClick={toggleTheme}
          className="a-btn a-btn-ghost w-full justify-between !px-2"
          aria-pressed={isDark}
        >
          <span>Theme</span>
          <span>{isDark ? 'Dark' : 'Light'}</span>
        </button>
        <a
          href="/"
          target="_blank"
          rel="noreferrer"
          className="a-btn a-btn-secondary w-full justify-between"
        >
          <span>View Site</span>
          <span aria-hidden="true">↗</span>
        </a>
        <button
          type="button"
          data-leave-guard="true"
          onClick={handleSignOut}
          className="a-btn a-btn-ghost w-full justify-between !px-2"
        >
          <span>Sign out</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
