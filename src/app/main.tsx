import { render } from "preact";
import { registerServiceWorker } from "../pwa/register";
import { App } from "./App";

const root = document.getElementById("app");
if (root) render(<App />, root);
registerServiceWorker();
