import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { StoryProvider } from "./context/StoryContext";
import ErrorBoundary from "./components/ErrorBoundary";
import "./index.css";

window.__appMounted = true;
ReactDOM.createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <StoryProvider>
      <App />
    </StoryProvider>
  </ErrorBoundary>
);

