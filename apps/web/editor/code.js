/*
 * Runs in VS Code's page and tells the app two things: that the editor shows, and that the person pressed the one
 * key that goes back to Chat mode. Every other key is VS Code's. See src/code/code-mode.tsx.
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
  const look = () => (document.querySelector(".monaco-workbench .part.editor") ? tell("ready") : setTimeout(look, 100));
  look();
})();
