import React from 'react';
import { Link } from 'react-router-dom';

const Breadcrumb = ({ items }) => (
  <nav className="flex flex-wrap items-center gap-2 a-mono mb-4" aria-label="Breadcrumb">
    {items.map((item, index) => (
      <React.Fragment key={item.href || item.label}>
        {index > 0 && <span aria-hidden="true">/</span>}
        {item.href ? (
          <Link to={item.href} className="no-underline hover:underline" style={{ color: 'var(--mute)' }}>
            {item.label}
          </Link>
        ) : (
          <span style={{ color: 'var(--ink)' }}>{item.label}</span>
        )}
      </React.Fragment>
    ))}
  </nav>
);

export default Breadcrumb;
