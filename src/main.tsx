import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import MobileApp from "./MobileApp.tsx";
import "./index.css";

// Lightweight path routing: /mobile (and below) renders the phone-optimized
// shell; everything else is the desktop dashboard. The backend serves
// index.html for /mobile so deep links and refreshes work in production.
const isMobile = window.location.pathname.startsWith("/mobile");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {isMobile ? <MobileApp /> : <App />}
  </React.StrictMode>
);
