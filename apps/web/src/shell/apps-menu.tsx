import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, FloatButton, Icon } from "@unicron/ui";
import { AUTOMATIONS_PATH, CHATS_PATH, PROJECTS_PATH, SEARCH_PATH } from "../chat/route";
import { useNeedsYou } from "../tasks/tasks-state";
import { navigate } from "./navigation";

/** The phone's sections, as the tab bar lists them, and Search. Home holds the board (TH.4). */
const PLACES = [
  { label: "Home", icon: "home", path: "/" },
  { label: "Chats", icon: "chat", path: CHATS_PATH },
  { label: "Automations", icon: "timer", path: AUTOMATIONS_PATH },
  { label: "Projects", icon: "folder", path: PROJECTS_PATH },
] as const;

/**
 * In a thread on a phone, the tab bar folds into this one button beside the composer (Warpcore
 * canvas, Phone: in a thread), so the foot holds one bar. It opens the sections and Search, and it
 * carries Home's needs-you mark so nothing waiting goes unseen.
 */
export function AppsMenu() {
  const { count: waiting } = useNeedsYou();
  const mark = waiting ? { square: true as const, tone: "needs-you" as const, label: waiting === 1 ? "1 needs you" : `${waiting} need you` } : undefined;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<FloatButton size="l" icon="apps" label="Tabs: Home, Chats, Automations, Projects" mark={mark} />} />
      <DropdownMenuContent side="top" align="start" width="fit">
        {PLACES.map((place) => (
          <DropdownMenuItem key={place.label} onClick={() => navigate(place.path)}>
            <Icon name={place.icon} />
            {place.label === "Home" && waiting ? `Home · ${waiting === 1 ? "1 needs you" : `${waiting} need you`}` : place.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => navigate(SEARCH_PATH)}>
          <Icon name="search" />
          Search
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
