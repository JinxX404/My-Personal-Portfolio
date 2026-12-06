import React from 'react';
import { Link } from 'react-router-dom';
import Icon from 'components/AppIcon';

const TYPE_LABELS = {
  comment: 'NOTE',
  project: 'WORK',
  form: 'INBOX',
  system: 'SYS',
};

const RecentActivity = ({ activities }) => {
  return (
    <div className="a-list">
      {(activities || []).map((activity, idx) => {
        const inner = (
          <>
            <span className="a-row-idx">{String(idx + 1).padStart(2, '0')}</span>
            <div className="min-w-0">
              <p dir="auto" className="font-semibold text-sm truncate" style={{ color: 'var(--ink)' }}>
                {activity.title || activity.message}
              </p>
              <p dir="ltr" className="text-xs mt-0.5">
                <span className="a-mono me-2">{TYPE_LABELS[activity.type] || 'EVENT'}</span>
                {activity.detail && <bdi>{activity.detail}</bdi>}
                {activity.detail && activity.time && ' · '}
                {activity.time}
              </p>
            </div>
            <div className="a-row-actions">
              {activity.to && <Icon name="ArrowUpRight" size={14} style={{ color: 'var(--mute)' }} />}
            </div>
          </>
        );

        return activity.to ? (
          <Link
            key={activity.id}
            to={activity.to}
            className="a-row hover:opacity-80 transition-opacity"
          >
            {inner}
          </Link>
        ) : (
          <div key={activity.id} className="a-row">
            {inner}
          </div>
        );
      })}

      {(!activities || activities.length === 0) && (
        <div className="py-8 text-center">
          <p className="a-mono">No recent activity</p>
        </div>
      )}
    </div>
  );
};

export default RecentActivity;
