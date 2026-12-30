import { useEffect, useRef, useState, type ReactNode } from "react";
import { Banner, Button } from "@unicron/ui";
import { artifactOrigin } from "./origin";
import { appFonts, themeSnapshot } from "./theme-snapshot";
import "./artifacts.css";

/** Taller than any real page; past it, a reported height is noise. */
const MAX_REPORTED_HEIGHT = 100_000;
/** T4.9: how long a frame on screen may stay silent before the artifact host counts as down. */
export const ARTIFACT_WAIT_MS = 10_000;

type Props = {
  /** The artifact, as one HTML file. It runs on the artifact host, never in the app. */
  html: string;
  /** Names the frame for screen readers. */
  title: string;
  /** Defaults to the configured host. */
  origin?: string | null;
  /** As tall as the page reports, with no cap: the frame stands in a pane that scrolls (the beside pane). */
  fill?: boolean;
  /** A small picture of the page: a frame of one set size the caller scales down, and `instead` where the page can't be drawn. */
  picture?: { instead: ReactNode };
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
export function ArtifactFrame({ html, title, origin = artifactOrigin(), fill = false, picture, onReady }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  // T4.9: the host never answered, so the frame shows why there's nothing and a way to ask again.
  const [down, setDown] = useState(false);
  const [attempt, setAttempt] = useState(0);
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
        if (wait) clearTimeout(wait);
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

    // The frame loads lazily, so the clock starts once it's on screen. A host that never says it's ready is down.
    let wait: ReturnType<typeof setTimeout> | null = null;
    const startClock = () => {
      if (wait || loaded) return;
      wait = setTimeout(() => current && !loaded && setDown(true), ARTIFACT_WAIT_MS);
    };
    const seen = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && startClock());
    if (seen) seen.observe(target);
    else startClock();

    // useTheme toggles `dark` on <html>; follow it.
    const themeWatch = new MutationObserver(() => {
      if (loaded) post({ type: "warpcore:artifact-theme", ...themeSnapshot() });
    });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => {
      current = false;
      if (wait) clearTimeout(wait);
      seen?.disconnect();
      removeEventListener("message", onMessage);
      themeWatch.disconnect();
    };
  }, [html, origin, attempt]);

  if (picture && (!origin || down)) return picture.instead;
  if (!origin) return null;
  if (down)
    return (
      <div data-artifact-down="">
        <Banner
          tone="critical"
          size="compact"
          title="Artifact unavailable"
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDown(false);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          }
        />
      </div>
    );
  return (
    <iframe
      ref={frame}
      // A new frame for new HTML, or for Try again: the one before has already had its one load.
      key={`${html}:${attempt}`}
      src={`${origin}/frame`}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      allow=""
      loading="lazy"
      data-testid="artifact-frame"
      data-fill={fill ? "" : undefined}
      data-picture={picture ? "" : undefined}
      className="artifact-frame block w-full border-0"
      style={height === null || picture ? undefined : { height }}
    />
  );
}
