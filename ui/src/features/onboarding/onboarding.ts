/** @part-of ui.onboarding */
import { defaultVault } from "../../bridge/core";
import type { IconName } from "../../shell/Icon";
import { type Preferences, setPreference } from "../../shell/preferences";
import { createStore } from "../../shell/store";
import { app, applyLayout, refreshTree, setVault } from "../../shell/workspace";

/**
 * The first run: how the screen should look and where the notes live, then the folder is
 * opened. The answers stay on this device.
 */
export interface Answers {
  /** How they like their screen: calm, balanced or dense. */
  look: string;
  /** Where notes will live when no folder is open yet; empty means Documents, Folio. */
  folder: string;
}

export const EMPTY: Answers = { look: "", folder: "" };

export interface Option {
  id: string;
  label: string;
  hint?: string;
  icon?: IconName;
}

/** One choice that sets spacing and detail together; each can be changed alone in Settings. */
export const LOOKS: (Option & { density: Preferences["density"]; detail: Preferences["detail"] })[] = [
  { id: "calm", label: "Calm", hint: "Lots of room, only what matters", density: "roomy", detail: "essentials" },
  { id: "balanced", label: "Balanced", hint: "The useful details, comfortably spaced", density: "regular", detail: "balanced" },
  { id: "dense", label: "Everything at once", hint: "Tight rows, every detail", density: "compact", detail: "everything" },
];

/** Take a look on: the app behind the setup changes straight away. */
export function wear(look: string): void {
  const found = LOOKS.find((l) => l.id === look);
  if (!found) return;
  setPreference("density", found.density);
  setPreference("detail", found.detail);
}

const DONE = "lokus.onboarded";

export const onboarding = createStore<{ open: boolean }>({ open: false });

/** Show the setup to someone who has never been through it. */
export function startOnboarding(): void {
  if (localStorage.getItem(DONE) !== null) return;
  // A folder is already open: this person has been through it, and only the window's memory of that was lost.
  if (app.get().vault) return localStorage.setItem(DONE, new Date().toISOString());
  onboarding.set({ open: true });
}

export function leaveOnboarding(): void {
  localStorage.setItem(DONE, new Date().toISOString());
  onboarding.set({ open: false });
}

/** One line of the set-up: what it says while it happens, and the work behind it. */
export interface Job {
  id: string;
  says: string;
  run(): Promise<void>;
}

/** What the answers turn into, in the order it is shown being done. */
export function jobs(a: Answers): Job[] {
  if (app.get().vault) return [];
  return [
    {
      id: "folder",
      says: a.folder ? "Opening the folder you chose" : "Making a home for your notes in Documents",
      run: async () => {
        if (a.folder) return setVault(a.folder);
        const at = await defaultVault(false);
        await setVault(at.root, () => defaultVault(true));
      },
    },
  ];
}

/** Leave the setup and show what was made. */
export async function finish(): Promise<void> {
  leaveOnboarding();
  applyLayout();
  await refreshTree().catch(() => {});
}
