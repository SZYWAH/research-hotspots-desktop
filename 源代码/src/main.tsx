import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { isAgentGalaxyBackgroundReviewMode } from "./lib/agentGalaxyBackgroundReview";
import { isAgentGalaxyFlowReviewMode } from "./lib/agentGalaxyFlowReview";
import { isAgentGalaxyImmersiveReviewMode } from "./lib/agentGalaxyImmersiveReview";
import { isAgentGalaxyOrbitPrototypeMode } from "./lib/agentGalaxyOrbitPrototype";
import "./index.css";

const AgentGalaxyImmersiveReview = React.lazy(
  () => import("./components/AgentGalaxyImmersiveReview"),
);
const AgentGalaxyBackgroundReview = React.lazy(
  () => import("./components/AgentGalaxyBackgroundReview"),
);
const AgentGalaxyFlowReview = React.lazy(
  () => import("./components/AgentGalaxyFlowReview"),
);
const AgentGalaxyOrbitPrototype = React.lazy(
  () => import("./components/AgentGalaxyOrbitPrototype"),
);
const GalaxyBirthContinuityReview = React.lazy(
  () => import("./components/GalaxyBirthContinuityReview"),
);
const GalaxyBirthArtReview = import.meta.env.DEV
  ? React.lazy(() => import("./components/GalaxyBirthArtReview"))
  : () => null;
const fallback = <div style={{ position: "fixed", inset: 0, background: "#01040a" }} />;
const immersiveFallback = (
  <div style={{ position: "fixed", inset: 0, background: "#000" }} />
);
const birthContinuityReview = import.meta.env.DEV
  && new URLSearchParams(window.location.search).get("galaxy-birth-continuity-review") === "1";
const birthArtReview = import.meta.env.DEV
  && new URLSearchParams(window.location.search).get("galaxy-birth-art-review") === "1";
const birthDeepSpaceReview = import.meta.env.DEV
  && new URLSearchParams(window.location.search).get("galaxy-birth-deep-space-review") === "1";
const content = birthArtReview || birthDeepSpaceReview ? (
  <React.Suspense fallback={fallback}><GalaxyBirthArtReview staticGate={birthDeepSpaceReview} /></React.Suspense>
) : birthContinuityReview ? (
  <React.Suspense fallback={fallback}>
    <GalaxyBirthContinuityReview />
  </React.Suspense>
) : isAgentGalaxyImmersiveReviewMode() ? (
  <React.Suspense fallback={immersiveFallback}>
    <AgentGalaxyImmersiveReview />
  </React.Suspense>
) : isAgentGalaxyFlowReviewMode() ? (
  <React.Suspense fallback={fallback}>
    <AgentGalaxyFlowReview />
  </React.Suspense>
) : isAgentGalaxyOrbitPrototypeMode() ? (
  <React.Suspense fallback={fallback}>
    <AgentGalaxyOrbitPrototype />
  </React.Suspense>
) : isAgentGalaxyBackgroundReviewMode() ? (
  <React.Suspense fallback={fallback}>
    <AgentGalaxyBackgroundReview />
  </React.Suspense>
) : (
  <App />
);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {content}
  </React.StrictMode>,
);
