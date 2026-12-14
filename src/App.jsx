import React from "react";
import { HelmetProvider } from 'react-helmet-async';
import Routes from "./Routes";
import { PortfolioSettingsProvider } from "./context/PortfolioSettingsContext";
import { ToastProvider } from "./context/ToastContext";
import { PageMetaProvider } from "./components/PageMeta";
import Toast from "./components/Toast";

function App() {
  return (
    <HelmetProvider>
      <ToastProvider>
        <PortfolioSettingsProvider>
          {/* Skills/Projects providers live in Routes, gated by route
              (#148): /privacy, /login and 404s fetch neither. */}
          <PageMetaProvider>
            <Routes />
            <Toast />
          </PageMetaProvider>
        </PortfolioSettingsProvider>
      </ToastProvider>
    </HelmetProvider>
  );
}

export default App;
