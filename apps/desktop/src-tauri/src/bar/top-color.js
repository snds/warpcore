// The colour at the top middle of the page showing now, as [red, green, blue], or null. The shell asks for it and
// gives the bar over the page the same one (bar.rs). It reads the page and changes nothing in it.
// PLAIN_DARK is the web view's own ground for a dark page that sets none.
(() => {
  try {
    const root = document.documentElement;
    const asked = getComputedStyle(root).colorScheme;
    const schemes = asked && asked !== "normal" ? asked : (document.querySelector('meta[name="color-scheme"]')?.content ?? "");
    const dark = schemes.includes("dark") && (!schemes.includes("light") || matchMedia("(prefers-color-scheme: dark)").matches);
    // A canvas reads any way of writing a colour, and lays see-through ones over what's under them.
    const paint = new OffscreenCanvas(1, 1).getContext("2d");
    const lay = (color) => {
      paint.fillStyle = color;
      paint.fillRect(0, 0, 1, 1);
    };
    lay(dark ? "PLAIN_DARK" : "#fff");
    const over = [];
    for (let at = document.elementFromPoint(innerWidth / 2, 1); at; at = at.parentElement ?? at.getRootNode().host) over.push(at);
    // The page's own ground fills the window even where its elements don't reach.
    for (const ground of [document.body, root]) if (ground && !over.includes(ground)) over.push(ground);
    for (const element of over.reverse()) lay(getComputedStyle(element).backgroundColor);
    return [...paint.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  } catch {
    return null;
  }
})()
