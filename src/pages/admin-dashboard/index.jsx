import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProjects } from 'context/ProjectsContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { listMessages, MESSAGES_CHANGED_EVENT } from 'services/messagesService';
import { useSkills } from 'context/SkillsContext';
import { fetchAllFaqs, fetchAllServices } from 'services/servicesService';
import { SectionHeader } from 'components/admin/AdminPrimitives';

import RecentActivity from './components/RecentActivity';
import ContentChecklist from './components/ContentChecklist';
import ArabicChecklist, { arabicGaps } from './components/ArabicChecklist';

const formatDay = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
};

const STATUS_LABELS = {
  published: 'Published',
  draft: 'Draft',
  in_progress: 'In progress',
};

const AdminDashboard = () => {
  const { projects, loading: projectsLoading } = useProjects();
  const { profile, careerData, settings } = usePortfolioSettings();
  const { skillCategories } = useSkills();
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [services, setServices] = useState([]);
  const [faqs, setFaqs] = useState([]);

  // Services and FAQ feed the Arabic checklist and state strip.
  useEffect(() => {
    let active = true;
    Promise.all([fetchAllServices(), fetchAllFaqs()]).then(([s, f]) => {
      if (!active) return;
      setServices(s.success ? s.data : []);
      setFaqs(f.success ? f.data : []);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const load = () =>
      listMessages().then((result) => {
        if (!active) return;
        setMessages(result.success ? result.data : []);
        setMessagesLoading(false);
      });
    load();
    window.addEventListener(MESSAGES_CHANGED_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(MESSAGES_CHANGED_EVENT, load);
    };
  }, []);

  const metrics = useMemo(() => ({
    published: projects.filter((p) => p.publishing_status === 'published').length,
    drafts: projects.filter((p) => p.publishing_status === 'draft').length,
    featured: projects.filter((p) => p.featured && p.publishing_status === 'published').length,
    newMessages: messages.filter((m) => (m.status || 'new') === 'new').length,
    servicesLive: services.filter((s) => s.published).length,
  }), [projects, messages, services]);

  const arMissingCount = useMemo(
    () => arabicGaps({ projects, settings, skillCategories, services, faqs }).length,
    [projects, settings, skillCategories, services, faqs]
  );

  // Project edits and incoming messages in one timeline, newest first.
  const recentActivities = useMemo(() => {
    const projectItems = projects.map((project) => ({
      id: `project-${project.id}`,
      type: 'project',
      title: project.title,
      detail: STATUS_LABELS[project.publishing_status] || project.publishing_status || 'Project',
      at: project.updated_at || project.created_at,
      to: `/admin/projects/${project.id}`,
    }));
    const messageItems = messages.map((message) => ({
      id: `message-${message.id}`,
      type: 'form',
      title: message.subject || 'New message',
      detail: `Message from ${message.name}`,
      at: message.created_at,
      to: '/admin/messages',
    }));
    return [...projectItems, ...messageItems]
      .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))
      .slice(0, 8)
      .map((item) => ({ ...item, time: formatDay(item.at) }));
  }, [projects, messages]);

  const loadingValue = (value, isLoading) => (isLoading ? '…' : value);

  return (
    <div>
      <SectionHeader
        num="00"
        title="Overview"
        placement="/"
        placementLabel="LIVE PORTFOLIO"
        right={
          <Link to="/admin/projects/new" className="a-btn a-btn-primary">
            New Project
          </Link>
        }
      />

      <p className="text-sm mb-6">
        Signed in as <span dir="auto" style={{ color: 'var(--ink)', fontWeight: 600 }}>{profile?.full_name || 'Admin'}</span>. Summary of published work, translation parity, and incoming messages.
      </p>

      {/* State Strip */}
      <div className="a-strip-bar" aria-label="Portfolio state strip">
        <Link to="/admin/projects" className="a-strip-item">
          <strong>{loadingValue(metrics.published, projectsLoading)}</strong>
          <span>Live Projects</span>
        </Link>
        <Link to="/admin/projects" className="a-strip-item">
          <strong>{loadingValue(metrics.featured, projectsLoading)}</strong>
          <span>Featured</span>
        </Link>
        <Link to="/admin/projects" className="a-strip-item">
          <strong>{loadingValue(metrics.drafts, projectsLoading)}</strong>
          <span>Drafts</span>
        </Link>
        <Link to="/admin/messages" className="a-strip-item">
          <strong style={metrics.newMessages > 0 ? { color: 'var(--acc)' } : undefined}>
            {loadingValue(metrics.newMessages, messagesLoading)}
          </strong>
          <span>Unread Inbox</span>
        </Link>
        <Link to="/admin/services" className="a-strip-item">
          <strong>{metrics.servicesLive}</strong>
          <span>Services Live</span>
        </Link>
        <a href="#needs-attention" className="a-strip-item">
          <strong style={arMissingCount > 0 ? { color: 'var(--a-warn)' } : { color: 'var(--a-ok)' }}>
            {arMissingCount}
          </strong>
          <span>AR Gaps</span>
        </a>
      </div>

      {/* 01 Needs Attention */}
      <section id="needs-attention" className="mb-10">
        <SectionHeader
          num="01"
          title="Needs Attention"
          placement="/ar"
          placementLabel="ARABIC SITE"
        />
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <ContentChecklist projects={projects} profile={profile} careerData={careerData} />
          <ArabicChecklist
            projects={projects}
            settings={settings}
            skillCategories={skillCategories}
            services={services}
            faqs={faqs}
          />
        </div>
      </section>

      {/* 02 Recent Changes */}
      <section>
        <SectionHeader
          num="02"
          title="Recent Changes"
          right={
            <Link to="/admin/projects" className="a-btn a-btn-ghost">
              All Projects →
            </Link>
          }
        />
        <RecentActivity activities={recentActivities} />
      </section>
    </div>
  );
};

export default AdminDashboard;
