import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import "./styles/style.css";

const root = document.getElementById("root")!;

const textFields = 'input:not([type]), input[type="text"], input[type="number"], textarea';
const preventOutsideTextFields = (event: Event) => {
  if (!(event.target instanceof Element && event.target.closest(textFields)))
    event.preventDefault();
};
root.addEventListener("selectstart", preventOutsideTextFields);
root.addEventListener("contextmenu", preventOutsideTextFields);
root.addEventListener("dragstart", (event) => event.preventDefault());
root.addEventListener("auxclick", (event) => event.preventDefault());
root.addEventListener(
  "wheel",
  (event) => {
    if (event.ctrlKey) event.preventDefault();
  },
  { passive: false },
);
// Safariはトラックパッドのピンチ操作をgestureイベントとして通知する。
root.addEventListener("gesturestart", (event) => event.preventDefault());
root.addEventListener("gesturechange", (event) => event.preventDefault());

createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
