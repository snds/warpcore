import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, FloatButton, Icon } from "@unicron/ui";
import { CHATS_PATH, PROJECTS_PATH, SEARCH_PATH, TASKS_PATH } from "../chat/route";
import { useNeedsYou } from "../tasks/tasks-state";
import { navigate } from "./navigation";

/** The phone's sections, as the tab bar lists them, and Search. */
const PLACES = [
  { label: "Home", icon: "home", path: "/" },
  { label: "Board", icon: "dashboard", path: TASKS_PATH },
  { label: "Projects", icon: "folder", path: PROJECTS_PATH },
  { label: "Chats", icon: "chat", path: CHATS_PATH },
] as const;

/**
 * In a thread on a phone, the tab bar folds into this one button beside the composer (Warpcore
 * canvas, Phone: in a thread), so the foot holds one bar. It opens the sections and Search, and it
 * carries Board's needs-you mark so nothing waiting goes unseen.
 */
export function AppsMenu() {
  const { count: waiting } = useNeedsYou();
  const mark = waiting ? { square: true as const, tone: "needs-you" as const, label: waiting === 1 ? "1 needs you" : `${waiting} need you` } : undefined;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<FloatButton size="l" icon="apps" label="Tabs: Home, Board, Projects, Chats" mark={mark} />} />
      <DropdownMenuContent side="top" align="start" width="fit">
        {PLACES.map((place) => (
          <DropdownMenuItem key={place.label} onClick={() => navigate(place.path)}>
            <Icon name={place.icon} />
            {place.label === "Board" && waiting ? `Board · ${waiting === 1 ? "1 needs you" : `${waiting} need you`}` : place.label}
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
