import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { countNewMessages, MESSAGES_CHANGED_EVENT } from 'services/messagesService';

const Sidebar = ({ isOpen, onClose }) => {
  const location = useLocation();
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

  const items = [
    { name: 'Dashboard', path: '/admin-dashboard' },
    { name: 'Projects', path: '/projects-manager' },
    { name: 'Messages', path: '/messages-manager', badge: newMessages },
    { name: 'Skills', path: '/skills-manager' },
    { name: 'Services', path: '/services-manager' },
    { name: 'Settings', path: '/settings-manager' },
  ];

  return (
    <aside className={`admin-nav ${isOpen ? 'open' : ''}`}>
      <div className="flex items-center justify-between px-3 py-4 border-b" style={{ borderColor: 'var(--adm-line)' }}>
        <strong className="text-sm">Portfolio admin</strong>
        <button type="button" className="lg:hidden text-sm" onClick={onClose} aria-label="Close menu">Close</button>
      </div>
      <nav className="p-2 grid gap-1" aria-label="Admin">
        {items.map((item) => (
          <Link
            key={item.path}
            to={item.path}
            onClick={onClose}
            className={location.pathname === item.path ? 'on' : undefined}
          >
            <span>{item.name}</span>
            {item.badge > 0 && <span className="admin-count">{item.badge}</span>}
          </Link>
        ))}
      </nav>
      <div className="p-3 mt-4 border-t text-sm" style={{ borderColor: 'var(--adm-line)' }}>
        <Link to="/">View site</Link>
      </div>
    </aside>
  );
};

export default Sidebar;
