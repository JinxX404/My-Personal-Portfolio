import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ThemeProvider } from "context/ThemeContext";
import "./styles/tailwind.css";
import "./styles/index.css";
import "./styles/style-d.css";
import "./styles/admin.css";

const container = document.getElementById("root");
const root = createRoot(container);

root.render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>
);
