import { registerIcons } from "@unicron/ui";

/*
 * Three of IBM Carbon's drawings Warpcore uses that left Unicron's curated set in 1.1 (Unicron 98: 47 extras were
 * cut so no app pays for icons it never draws). Registered here, as Unicron's docs/08-migrating-to-1.1.md says, with
 * the exact markup 1.0 drew, so nothing looks different. Carbon's icons are Apache-2.0 (© IBM Corp.).
 *
 *   currency       Spend, in the command menu
 *   volume--up     a doc's audio block
 *   minimize       a maximized pane's way back
 *
 * Imported once by main.tsx, and by the test setup, before anything draws.
 */
registerIcons({
  currency: '<path d="M21,12V10H17V7H15v3H13a2.002,2.002,0,0,0-2,2v3a2.002,2.002,0,0,0,2,2h6v3H11v2h4v3h2V22h2a2.0023,2.0023,0,0,0,2-2V17a2.002,2.002,0,0,0-2-2H13V12Z"/><path d="M16,4A12,12,0,1,1,4,16,12.0353,12.0353,0,0,1,16,4m0-2A14,14,0,1,0,30,16,14.0412,14.0412,0,0,0,16,2Z"/>',
  "volume--up": '<path d="M27.16,8.08,25.63,9.37a10,10,0,0,1-.29,13.23L26.81,24a12,12,0,0,0,.35-15.88Z"/><path d="M21.58,12a6,6,0,0,1-.18,7.94l1.47,1.36a8,8,0,0,0,.23-10.59Z"/><path d="M18,30a1,1,0,0,1-.71-.3L9.67,22H3a1,1,0,0,1-1-1H2V11a1,1,0,0,1,1-1H9.67l7.62-7.7a1,1,0,0,1,1.41,0A1,1,0,0,1,19,3V29A1,1,0,0,1,18,30ZM4,20h6.08a1,1,0,0,1,.71.3L17,26.57V5.43L10.79,11.7a1,1,0,0,1-.71.3H4Z"/>',
  minimize: '<path d="M4 18 4 20 10.586 20 2 28.582 3.414 30 12 21.414 12 28 14 28 14 18 4 18z"/><path d="M30 3.416 28.592 2 20 10.586 20 4 18 4 18 14 28 14 28 12 21.414 12 30 3.416z"/>',
});

declare module "@unicron/ui" {
  interface UnicronIconRegistry {
    currency: true;
    "volume--up": true;
    minimize: true;
  }
}
