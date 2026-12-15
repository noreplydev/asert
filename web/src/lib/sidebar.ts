import { atom } from "jotai";

const CLOSED_KEY = "asert.sidebar.closed";

function loadClosed(): boolean {
  try {
    // On a phone it leaves the page a third of the screen: closed on every visit, however it was left.
    if (matchMedia("(max-width: 700px)").matches) return true;
    return localStorage.getItem(CLOSED_KEY) === "1";
  } catch {
    return false;
  }
}

function saveClosed(closed: boolean) {
  try {
    localStorage.setItem(CLOSED_KEY, closed ? "1" : "0");
  } catch {
    // Private mode: the sidebar comes back open next visit.
  }
}

/**
 * Atoms, not workspace state: the workspace renders every open document's editor, and a sidebar toggle is none of
 * their business. Read these only in the sidebar; everything else writes.
 */
const closed = atom(loadClosed());
const afterChat = atom(false);
// The sidebar was open when Esc Esc took its room for the chat: it reopens when the chat closes, unless the user
// opened or closed it themselves meanwhile.
const lent = atom(false);

export const sidebarClosedAtom = atom((get) => get(closed));
/** Reopening as the chat closes: it waits for the chat to leave, so the sheet moves back once. */
export const sidebarAfterChatAtom = atom((get) => get(afterChat));

/** The user's own open or close. */
export const setSidebarClosedAtom = atom(null, (get, set, next: boolean | ((closed: boolean) => boolean)) => {
  const value = typeof next === "function" ? next(get(closed)) : next;
  set(lent, false);
  set(afterChat, false);
  set(closed, value);
  saveClosed(value);
});

/** Esc Esc opened the chat and needs the sidebar's room (true); the chat closed and can give it back (false). */
export const chatRoomAtom = atom(null, (get, set, needed: boolean) => {
  if (needed) {
    set(lent, !get(closed));
    set(afterChat, false);
    set(closed, true);
    saveClosed(true);
  } else if (get(lent)) {
    set(lent, false);
    set(afterChat, true);
    set(closed, false);
    saveClosed(false);
  }
});
