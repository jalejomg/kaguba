import { render } from "preact";
import { prepareLaunch, recordNewInstall, standalone } from "../pwa/launch";
import { registerServiceWorker } from "../pwa/register";
import { App } from "./App";

addEventListener("appinstalled", recordNewInstall);

const root = document.getElementById("app");
if (root) {
  if (standalone() && location.pathname === "/") {
    void prepareLaunch().finally(() => render(<App />, root));
  } else {
    render(<App />, root);
    void prepareLaunch();
  }
}
registerServiceWorker();
