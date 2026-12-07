import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, HashRouter } from "react-router-dom";
import "@fontsource-variable/inter";
import "./styles.css";
import App from "./App.jsx";
import { WP } from "./host.js";
import { LangProvider } from "./i18n.jsx";

// Inside WordPress: our own shadow root, so WP admin's CSS and ours never touch each other,
// and #/... links, because the admin page's own address must stay admin.php?page=...
function wordpressRoot() {
  const host = document.getElementById("smnet-pm-root");
  const shadow = host.attachShadow({ mode: "open" });
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = WP.cssUrl;
  // fonts declared inside a shadow root are ignored by browsers: declare them on the page too
  link.onload = () => {
    const faces = [...link.sheet.cssRules].filter((r) => r instanceof CSSFontFaceRule)
      .map((r) => r.cssText.replace(/url\("?([^")]+)"?\)/g, (_, u) => `url("${new URL(u, WP.cssUrl)}")`));
    const style = document.createElement("style");
    style.textContent = faces.join("\n");
    document.head.appendChild(style);
  };
  shadow.appendChild(link);
  const app = document.createElement("div");
  app.className = "smnet-app";
  shadow.appendChild(app);
  return app;
}

const Router = WP ? HashRouter : BrowserRouter;
ReactDOM.createRoot(WP ? wordpressRoot() : document.getElementById("root")).render(
  <React.StrictMode>
    <LangProvider>
      <Router>
        <App />
      </Router>
    </LangProvider>
  </React.StrictMode>
);
