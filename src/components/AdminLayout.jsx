import React, { useState } from 'react';
import Sidebar from 'pages/admin-dashboard/components/Sidebar';

const AdminLayout = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="admin-shell">
      {sidebarOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          aria-label="Close menu"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="admin-main min-h-screen">
        <div className="lg:hidden sticky top-0 z-20 flex items-center justify-between border-b px-4 py-3" style={{ background: 'var(--adm-surface)', borderColor: 'var(--adm-line)' }}>
          <button type="button" className="text-sm font-semibold" onClick={() => setSidebarOpen(true)}>Menu</button>
          <span className="text-sm">Portfolio admin</span>
        </div>
        {children}
      </div>
    </div>
  );
};

export default AdminLayout;
