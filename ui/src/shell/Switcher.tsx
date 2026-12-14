/** @part-of ui.shell */
import { type FormEvent, useEffect, useRef, useState } from "react";

import { defaultVault, forgetVault, listVaults, type VaultInfo } from "../bridge/core";
import { Icon } from "./Icon";
import { useStore } from "./store";
import { app, chooseVault, notify, setVault } from "./workspace";

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const letter = (name: string) => (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "L").toUpperCase();

/**
 * The workspace's name at the top of the sidebar, and the list it opens: every workspace on
 * this computer, with a way to make another. A workspace is a folder.
 */
export function WorkspaceSwitcher() {
  const vault = useStore(app, (s) => s.vault);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState<VaultInfo[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    void listVaults().then(setAll, () => {});
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    setAdding(false);
    setName("");
  };
  const go = (root: string) => {
    close();
    void setVault(root).catch((e) => notify(said(e)));
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const wanted = name.trim();
    if (!wanted) return;
    close();
    // Find the folder first; it is made and opened only after this window has saved and flushed.
    void defaultVault(false, wanted)
      .then((at) => setVault(at.root, () => defaultVault(true, wanted)))
      .catch((err) => notify(said(err)));
  };
  const called = vault?.name ?? "";

  return (
    <div className="switcher" ref={box}>
      <button className="vault-name" aria-haspopup="menu" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <span className="vault-badge">{letter(called)}</span>
        <span className="tree-name">{called}</span>
        <Icon name="down" size={12} />
      </button>
      {open && (
        <div className="switcher-menu" role="menu">
          <div className="switcher-current">
            <span className="vault-badge big">{letter(called)}</span>
            <div>
              <strong>{called}</strong>
              <small title={vault?.root}>{vault?.root}</small>
            </div>
          </div>
          <div className="switcher-actions">
            <button onClick={() => (close(), app.set({ settings: "appearance" }))}>
              <Icon name="settings" size={13} /> Settings
            </button>
          </div>
          <hr />
          <div className="switcher-list">
            {all.map((v) => (
              <div key={v.root} className="switcher-row">
                <button role="menuitem" title={v.root} onClick={() => go(v.root)}>
                  <span className="vault-badge">{letter(v.name)}</span>
                  <span className="switcher-names">
                    <span className="tree-name">{v.name}</span>
                  </span>
                  {v.root === vault?.root && <Icon name="check" size={13} />}
                </button>
                {v.root !== vault?.root && (
                  <button
                    className="switcher-forget"
                    title="Remove from this list. The folder stays on your computer."
                    aria-label={`Remove ${v.name} from the list`}
                    onClick={() => void forgetVault(v.root).then(() => setAll((had) => had.filter((x) => x.root !== v.root)))}
                  >
                    <Icon name="close" size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {adding ? (
            <form className="switcher-add" onSubmit={add}>
              <input autoFocus value={name} maxLength={60} placeholder="Workspace name" aria-label="Name of the new workspace" onChange={(e) => setName(e.target.value)} />
              <button className="primary" disabled={!name.trim()}>
                Create
              </button>
            </form>
          ) : (
            <button className="switcher-new" onClick={() => setAdding(true)}>
              <Icon name="plus" size={13} /> Add workspace
            </button>
          )}
          <hr />
          <button className="switcher-quiet" onClick={() => (close(), void chooseVault())}>
            Open a folder as a workspace…
          </button>
        </div>
      )}
    </div>
  );
}
