import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * One solid action per screen (apps-contract §5, Warpcore U-04). The top bar's create button is the
 * screen's primary only while nothing else on screen is: a page with its own primary (a plan's
 * Start, a review's Approve, an ended task's New task from this one, About's update) or a needs-you
 * block's solid action says so with `useClaimPrimary`, and the create button turns neutral. A page's
 * own primary outranks the shell's needs-you block: while one shows, the block's action is drawn in
 * outline (`usePagePrimaryClaimed`). On a phone the strip drops its solid action while the screen's
 * bottom row holds a primary.
 *
 * The provider sits above the shell's notices, whose block is drawn through a portal from there: a
 * claim made under the provider's reach is the only kind that counts.
 */
type ClaimFrom = "page" | "needs-you";
type Claims = { page: boolean; any: boolean; claim: (from: ClaimFrom) => () => void };

const PrimaryContext = createContext<Claims>({ page: false, any: false, claim: () => () => {} });

export function PagePrimaryProvider({ children }: { children: ReactNode }) {
  const [claims, setClaims] = useState({ page: 0, "needs-you": 0 });
  const claim = useCallback((from: ClaimFrom) => {
    setClaims((n) => ({ ...n, [from]: n[from] + 1 }));
    return () => setClaims((n) => ({ ...n, [from]: n[from] - 1 }));
  }, []);
  const page = claims.page > 0;
  const any = page || claims["needs-you"] > 0;
  const value = useMemo<Claims>(() => ({ page, any, claim }), [page, any, claim]);
  return <PrimaryContext.Provider value={value}>{children}</PrimaryContext.Provider>;
}

/**
 * While `on`, this screen shows a solid action of its own: the shell's create button stands down to
 * neutral. `from` is "needs-you" only for the shell's needs-you block, which a page's own primary outranks.
 */
export function useClaimPrimary(on: boolean, from: ClaimFrom = "page") {
  const { claim } = useContext(PrimaryContext);
  useEffect(() => (on ? claim(from) : undefined), [claim, on, from]);
}

/** Whether something on screen holds the screen's one solid action. */
export const usePrimaryClaimed = () => useContext(PrimaryContext).any;

/** Whether the page itself (not the shell's needs-you block) holds the screen's one solid action. */
export const usePagePrimaryClaimed = () => useContext(PrimaryContext).page;

/**
 * The phone's bottom row holds a strip of the screen's own (a chat's context strip, chat workspace
 * M1): the frame is pinned to its scrolled form while one shows, so the tab bar shrinks to the
 * active tab and the strip stands in the row beside it. Unicron places a strip in the row only
 * once the page has scrolled (a gap: an unscrolled "strip in the row" placement), so pinning is
 * the way there; the top row's wordmark hides with it, as when scrolled.
 */
type Pin = { pinned: boolean; pin: () => () => void };

const PinContext = createContext<Pin>({ pinned: false, pin: () => () => {} });

export function FramePinProvider({ children }: { children: ReactNode }) {
  const [pins, setPins] = useState(0);
  const pin = useCallback(() => {
    setPins((n) => n + 1);
    return () => setPins((n) => n - 1);
  }, []);
  const pinned = pins > 0;
  const value = useMemo<Pin>(() => ({ pinned, pin }), [pinned, pin]);
  return <PinContext.Provider value={value}>{children}</PinContext.Provider>;
}

/** While `on`, the phone's frame shows its scrolled form. */
export function usePinScrolledFrame(on: boolean) {
  const { pin } = useContext(PinContext);
  useEffect(() => (on ? pin() : undefined), [pin, on]);
}

/** Whether something pins the phone's frame to its scrolled form. */
export const useFramePinned = () => useContext(PinContext).pinned;
