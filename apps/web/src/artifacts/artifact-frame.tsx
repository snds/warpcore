import { useEffect, useRef, useState } from "react";
import { artifactOrigin } from "./origin";
import { appFonts, themeSnapshot } from "./theme-snapshot";
import "./artifacts.css";

/** Taller than any real page; past it, a reported height is noise. */
const MAX_REPORTED_HEIGHT = 100_000;

type Props = {
  /** The artifact, as one HTML file. It runs on the artifact host, never in the app. */
  html: string;
  /** Names the frame for screen readers. */
  title: string;
  /** Defaults to the configured host. */
  origin?: string | null;
  /** As tall as the page reports, with no cap: the frame stands in a pane that scrolls (the beside pane). */
  fill?: boolean;
  /** The page has said how tall it is, so it's drawn. */
  onReady?: () => void;
};

/**
 * An artifact, in a sandboxed frame on the artifact host's origin, in the app's theme. The frame
 * gets the HTML once, the theme and every Unicron token now and whenever the theme changes, and
 * the app's type. It sends back only its height.
 *
 * Messages to the frame go to "*", because a sandboxed frame's origin is opaque and has no name to
 * address. Nothing sent is secret from the artifact: its own HTML and the app's colours. The HTML
 * goes once only, so a page the artifact navigates to can't ask for it again.
 */
export function ArtifactFrame({ html, title, origin = artifactOrigin(), fill = false, onReady }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    const target = frame.current;
    if (!target || !origin) return;
    let loaded = false;
    let current = true;
    const post = (message: object) => target.contentWindow?.postMessage(message, "*");
    const sendFonts = () =>
      appFonts().then((fonts) => {
        if (current && fonts.length > 0) post({ type: "warpcore:artifact-theme", ...themeSnapshot(), fonts });
      });

    const onMessage = (event: MessageEvent) => {
      if (event.source !== target.contentWindow || event.origin !== "null") return;
      const data: unknown = event.data;
      if (!data || typeof data !== "object" || !("type" in data)) return;
      if (data.type === "warpcore:artifact-ready" && !loaded) {
        loaded = true;
        post({ type: "warpcore:artifact-load", html, ...themeSnapshot() });
        void sendFonts();
      } else if (data.type === "warpcore:artifact-height" && "height" in data) {
        const reported = data.height;
        if (typeof reported === "number" && Number.isFinite(reported) && reported >= 0) {
          setHeight(Math.min(Math.ceil(reported), MAX_REPORTED_HEIGHT));
          ready.current?.();
        }
      }
    };
    addEventListener("message", onMessage);

    // useTheme toggles `dark` on <html>; follow it.
    const themeWatch = new MutationObserver(() => {
      if (loaded) post({ type: "warpcore:artifact-theme", ...themeSnapshot() });
    });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => {
      current = false;
      removeEventListener("message", onMessage);
      themeWatch.disconnect();
    };
  }, [html, origin]);

  if (!origin) return null;
  return (
    <iframe
      ref={frame}
      // A new frame for new HTML: the one before has already had its one load.
      key={html}
      src={`${origin}/frame`}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      allow=""
      loading="lazy"
      data-testid="artifact-frame"
      data-fill={fill ? "" : undefined}
      className="artifact-frame block w-full border-0"
      style={height === null ? undefined : { height }}
    />
  );
}
