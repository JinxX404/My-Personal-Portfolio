// Entry for the component render smoke tests (#144): remaindersA.test.mjs
// bundles this with `vite build --ssr` and renders each tree to a string.
// Not imported by the app, so it never ships. Effects do not run during
// server rendering, so providers render their initial (empty/default)
// state -- exactly the first paint a visitor gets.
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from 'i18n/I18nContext';
import { ToastProvider } from 'context/ToastContext';
import { ProjectsProvider } from 'context/ProjectsContext';
import { PortfolioSettingsProvider } from 'context/PortfolioSettingsContext';
import Toast from 'components/Toast';
import AppImage from 'components/AppImage';
import LoadError from 'components/ui/LoadError';
import BidiText from 'components/style-d/BidiText';
import WorkBlock from 'components/style-d/WorkBlock';

const inPage = (path, node) => renderToString(
  <MemoryRouter initialEntries={[path]}>
    <I18nProvider>{node}</I18nProvider>
  </MemoryRouter>,
);

export const renders = {
  bidiText: () => renderToString(<BidiText text="hello world" />),
  appImage: () => renderToString(<AppImage src="/x.jpg" alt="cover" width={640} height={400} />),
  toastEmpty: () => renderToString(<ToastProvider><Toast /></ToastProvider>),
  loadErrorEn: () => inPage('/projects', <LoadError onRetry={() => {}} />),
  loadErrorAr: () => inPage('/ar/projects', <LoadError onRetry={() => {}} />),
  workBlockEmpty: () => inPage('/', (
    <PortfolioSettingsProvider>
      <ProjectsProvider>
        <WorkBlock num="01" />
      </ProjectsProvider>
    </PortfolioSettingsProvider>
  )),
};
