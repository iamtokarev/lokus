/** @part-of ui.onboarding */
import { formatKeys, runCommand } from "../../shell/commands";
import { Icon, type IconName } from "../../shell/Icon";
import { useStore } from "../../shell/store";
import { allNotes, app, openNote } from "../../shell/workspace";

interface Card {
  command: string;
  icon: IconName;
  title: string;
  about: string;
  keys?: string;
}

const CARDS: Card[] = [
  { command: "note.new", icon: "compose", title: "New note", about: "Start writing", keys: "Mod-n" },
  { command: "note.daily", icon: "calendar", title: "Today’s note", about: "One note for each day", keys: "Mod-Shift-d" },
  { command: "tasks.open", icon: "board", title: "Tasks", about: "Your board of things to do", keys: "Mod-Shift-t" },
  { command: "search.open", icon: "search", title: "Search", about: "Every word in every note", keys: "Mod-Shift-f" },
];

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 5 ? "Still up" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/** What shows when nothing is open: where to go next. */
export function Start() {
  const tree = useStore(app, (s) => s.tree);
  const notes = allNotes(tree)
    .filter((path) => !path.includes("/") && path !== "Tasks.md")
    .slice(0, 6);

  return (
    <div className="start">
      <div className="start-inner">
        <h1>{greeting()}</h1>
        <p className="start-sub">Where do you want to start?</p>
        <div className="start-grid">
          {CARDS.map((card) => (
            <button key={card.command} className="start-card" onClick={() => void runCommand(card.command)}>
              <span>
                <Icon name={card.icon} size={16} />
              </span>
              <span>
                <strong>{card.title}</strong>
                <small>{card.about}</small>
              </span>
              {card.keys && <kbd>{formatKeys(card.keys)}</kbd>}
            </button>
          ))}
        </div>

        {notes.length > 0 ? (
          <>
            <h2>Notes</h2>
            <div className="start-notes">
              {notes.map((path) => (
                <button key={path} onClick={() => void openNote(path)}>
                  <Icon name="note" size={14} />
                  {path.replace(/\.md$/, "")}
                </button>
              ))}
              <button onClick={() => void runCommand("palette.notes")}>
                <Icon name="goto" size={14} />
                Go to any note
                <kbd style={{ marginLeft: "auto" }}>{formatKeys("Mod-o")}</kbd>
              </button>
            </div>
          </>
        ) : (
          <div className="start-tools">
            <span>This folder has no notes yet. Want a few examples to look around with?</span>
            <button className="settings-button" onClick={() => void runCommand("vault.examples")}>
              Add example notes
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
