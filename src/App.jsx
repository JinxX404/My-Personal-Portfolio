import React from "react";
import { HelmetProvider } from 'react-helmet-async';
import Routes from "./Routes";
import { SkillsProvider } from "./context/SkillsContext";
import { ProjectsProvider } from "./context/ProjectsContext";
import { PortfolioSettingsProvider } from "./context/PortfolioSettingsContext";
import { ToastProvider } from "./context/ToastContext";
import { PageMetaProvider } from "./components/PageMeta";
import Toast from "./components/Toast";

function App() {
  return (
    <HelmetProvider>
      <ToastProvider>
        <PortfolioSettingsProvider>
          <SkillsProvider>
            <ProjectsProvider>
              <PageMetaProvider>
                <Routes />
                <Toast />
              </PageMetaProvider>
            </ProjectsProvider>
          </SkillsProvider>
        </PortfolioSettingsProvider>
      </ToastProvider>
    </HelmetProvider>
  );
}

export default App;
