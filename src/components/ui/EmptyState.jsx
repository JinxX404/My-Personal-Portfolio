import React from 'react';

const EmptyState = ({ title, description, actionLabel, onAction }) => (
  <div className="a-panel text-center py-10">
    <p className="a-mono">{title}</p>
    {description && (
      <p className="text-sm mt-2 max-w-md mx-auto">{description}</p>
    )}
    {actionLabel && onAction && (
      <button type="button" onClick={onAction} className="a-btn a-btn-primary mt-5">
        {actionLabel}
      </button>
    )}
  </div>
);

export default EmptyState;
