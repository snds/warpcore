/*
 * Runs in VS Code's page and tells the app two things: that the editor shows, and that the person pressed the one
 * key that goes back to Chat mode. Every other key is VS Code's. See src/code/code-mode.tsx.
 * It also carries word between the app and our extension (extension.cjs), which can't reach the app by itself.
 */
(() => {
  const app = document.currentScript.dataset.app;
  const tell = (warpcore) => window.parent.postMessage({ warpcore }, app);
  const mac = /mac/i.test(navigator.platform);
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.code !== "KeyH" || !event.ctrlKey || event.shiftKey || (mac ? !event.metaKey || event.altKey : !event.altKey || event.metaKey)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      tell("chat-mode");
    },
    true,
  );
  const channel = new BroadcastChannel(`warpcore:${new URLSearchParams(location.search).get("folder")}`);
  channel.onmessage = ({ data }) => data?.to === "chat" && window.parent.postMessage({ warpcore: "code", said: data }, app);
  window.addEventListener("message", ({ source, origin, data }) => {
    if (source === window.parent && origin === app && data?.warpcore === "chat") channel.postMessage({ ...data.said, to: "code" });
  });
  const look = () => (document.querySelector(".monaco-workbench .part.editor") ? tell("ready") : setTimeout(look, 100));
  look();
})();
