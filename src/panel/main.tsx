import React from "react";
import ReactDOM from "react-dom/client";
import { Panel } from "./Panel";
import "../styles/base.css";
import "./panel.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);
