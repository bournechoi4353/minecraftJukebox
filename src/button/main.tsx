import React from "react";
import ReactDOM from "react-dom/client";
import { HangingButton } from "./HangingButton";
import "../styles/base.css";
import "./button.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <HangingButton />
  </React.StrictMode>,
);
