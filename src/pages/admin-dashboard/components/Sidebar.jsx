import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTheme } from 'context/ThemeContext';
import { countNewMessages, MESSAGES_CHANGED_EVENT } from 'services/messagesService';

const NAV_ITEMS = [
  { num: '01', name: 'Overview', path: '/admin', exact: true },
  { num: '02', name: 'Work', path: '/admin/projects' },
  { num: '03', name: 'Inbox', path: '/admin/messages', hasBadge: true },
  { num: '04', name: 'Skills', path: '/admin/skills' },
  { num: '05', name: 'Services', path: '/admin/services' },
  { num: '06', name: 'Settings', path: '/admin/settings' },
];

const Sidebar = ({ isOpen, onClose }) => {
  const location = useLocation();
  const { isDark, toggleTheme } = useTheme();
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
    <aside className={`a-rail ${isOpen ? 'is-open' : ''}`} aria-label="Admin navigation">
      <div>
        <div className="a-rail-brand">
          <Link to="/admin" onClick={onClose} className="no-underline">
            <span className="a-cond text-lg block">Portfolio</span>
            <span className="a-mono text-[10px]">CMS / Style D</span>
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
              >
                <span className="flex items-center gap-2.5">
                  <span style={{ color: active ? 'var(--acc)' : 'var(--mute)' }}>{item.num}</span>
                  <span>{item.name}</span>
                </span>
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
      </div>
    </aside>
  );
};

export default Sidebar;
