/** Chrome's own "install" dialog, which a page may open once Chrome offers it. Other browsers never do. */
type InstallEvent = Event & { prompt: () => Promise<unknown> };

/** Offered once, often before Home's phone steps have loaded: kept here (in the first download) for them to open on a tap. */
export const install: { offer?: InstallEvent } = {};
addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  install.offer = event as InstallEvent;
});
