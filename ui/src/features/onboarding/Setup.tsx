/** @part-of ui.onboarding */
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { pickFolder } from "../../bridge/core";
import { Icon } from "../../shell/Icon";
import { app } from "../../shell/workspace";
import { type Answers, EMPTY, finish, type Job, jobs, leaveOnboarding, LOOKS, type Option, wear } from "./onboarding";
import { chime, done as doneSound, muteSounds, pop, soundsMuted, sweep, tick, wakeSounds } from "./sounds";

type Step = "hello" | "look" | "folder" | "building";

/** `--i` is a thing's place in line: the stylesheet turns it into when it arrives. */
const nth = (i: number) => ({ "--i": i }) as CSSProperties;

/** A heading that arrives a word at a time. */
function Said({ text, from = 0 }: { text: string; from?: number }) {
  return (
    <>
      {text.split(" ").map((word, i) => (
        <span key={i} className="ob-word" style={nth(from + i)}>
          {word}{" "}
        </span>
      ))}
    </>
  );
}

function Choice({ option, on, index, onPick }: { option: Option; on: boolean; index: number; onPick(): void }) {
  return (
    <button className={`ob-choice${on ? " on" : ""}`} style={nth(index)} aria-pressed={on} onClick={onPick}>
      {option.icon && (
        <span className="ob-choice-icon">
          <Icon name={option.icon} size={16} />
        </span>
      )}
      <span className="ob-choice-text">
        <strong>{option.label}</strong>
        {option.hint && <small>{option.hint}</small>}
      </span>
      <span className="ob-check">
        <Icon name="check" size={12} />
      </span>
    </button>
  );
}

/** The last screen: each thing the answers turn into, done in front of them. */
function Building({ answers, onOpen }: { answers: Answers; onOpen(): void }) {
  const list = useMemo<Job[]>(() => jobs(answers), [answers]);
  const [at, setAt] = useState(0);
  const [failed, setFailed] = useState("");
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      for (let i = 0; i < list.length; i++) {
        // Each line stays long enough to be read; the work itself is quicker than that.
        const pause = new Promise((r) => setTimeout(r, 700));
        try {
          await list[i].run();
        } catch (e) {
          setFailed(e instanceof Error ? e.message : String(e));
          return;
        }
        await pause;
        doneSound(i);
        setAt(i + 1);
      }
      setTimeout(chime, 250);
    })();
  }, [list]);
  const ready = at >= list.length;
  return (
    <section className="ob-ask building">
      <h1>{ready ? <Said key="ready" text="You’re all set." /> : <Said text="Setting up your Lokus" />}</h1>
      <ul className="ob-jobs">
        {list.map((job, i) => (
          <li key={job.id} className={i < at ? "done" : i === at ? (failed ? "failed" : "doing") : ""} style={nth(i)}>
            <span className="ob-job-mark">{i < at ? <Icon name="check" size={12} /> : null}</span>
            {job.says}
          </li>
        ))}
      </ul>
      {failed && <p className="ob-problem">That step did not work: {failed}. You can open Lokus anyway and nothing is lost.</p>}
      {(ready || failed) && (
        <button className="primary ob-go" autoFocus onClick={onOpen}>
          Open Lokus
        </button>
      )}
    </section>
  );
}

/** The first-run setup: how the screen looks and where the notes live. */
export default function Onboarding() {
  const [answers, setAnswers] = useState<Answers>(EMPTY);
  const [step, setStep] = useState<Step>("hello");
  const [muted, setMuted] = useState(soundsMuted());
  // Whether a folder was open when setup began decides if the folder question is asked at all.
  const hadVault = useRef(Boolean(app.get().vault));
  const order = useMemo<Step[]>(() => ["hello", "look", ...(hadVault.current ? [] : (["folder"] as Step[])), "building"], []);
  const index = order.indexOf(step);
  const set = (patch: Partial<Answers>) => setAnswers((a) => ({ ...a, ...patch }));

  const optionCount = { hello: 0, look: LOOKS.length, folder: 2, building: 0 }[step];
  useEffect(() => {
    if (step !== "hello") sweep();
    // One tick per thing as it lands, in time with the stylesheet's delays.
    for (let i = 0; i < optionCount; i++) tick(i, 0.42 + i * 0.055);
  }, [step, optionCount]);

  // A screen that has just arrived takes no clicks for a moment: the second click of a fast
  // double click was meant for the screen before it.
  const arrivedAt = useRef(0);
  useEffect(() => {
    arrivedAt.current = performance.now();
  }, [step]);
  const go = useCallback(
    (to: number) => {
      if (performance.now() - arrivedAt.current < 350) return;
      wakeSounds();
      setStep(order[Math.max(0, Math.min(order.length - 1, to))]);
    },
    [order],
  );
  const can = step === "look" ? Boolean(answers.look) : step !== "building";
  const next = useCallback(() => {
    if (can) go(index + 1);
  }, [can, go, index]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Enter" && step !== "building") {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [next, step]);

  const chooseLook = (id: string) => {
    wakeSounds();
    pop(true, LOOKS.findIndex((o) => o.id === id));
    set({ look: id });
    wear(id);
  };

  let ask;
  if (step === "hello") {
    ask = (
      <section className="ob-ask hello">
        <h1>
          <Said text="Hi there." />
        </h1>
        <p className="ob-line" style={nth(5)}>
          This is Lokus.
        </p>
        <p className="ob-line" style={nth(9)}>
          Your notes and tasks as plain markdown files on your own computer.
        </p>
        <p className="ob-line quiet" style={nth(15)}>
          {order.includes("folder") ? "Two questions" : "One question"} and you are in.
        </p>
        <button className="primary ob-go" style={nth(19)} autoFocus onClick={() => go(1)}>
          Set it up
        </button>
      </section>
    );
  } else if (step === "look") {
    ask = (
      <section className="ob-ask">
        <h1>
          <Said text="How do you like your screen?" />
        </h1>
        <p className="ob-sub">Some people want room to think, some want everything in view. You can change this any time in Settings.</p>
        <div className="ob-grid three looks">
          {LOOKS.map((o, i) => (
            <button
              key={o.id}
              className={`ob-choice big ob-look ${o.id}${answers.look === o.id ? " on" : ""}`}
              style={nth(i)}
              aria-pressed={answers.look === o.id}
              onClick={() => chooseLook(o.id)}
            >
              <span className="ob-look-pic" aria-hidden>
                {Array.from({ length: o.id === "calm" ? 3 : o.id === "balanced" ? 4 : 6 }, (_, row) => (
                  <i key={row}>
                    <b />
                    {o.id !== "calm" && <em />}
                    {o.id === "dense" && <em />}
                  </i>
                ))}
              </span>
              <span className="ob-choice-text">
                <strong>{o.label}</strong>
                <small>{o.hint}</small>
              </span>
              <span className="ob-check">
                <Icon name="check" size={12} />
              </span>
            </button>
          ))}
        </div>
      </section>
    );
  } else if (step === "folder") {
    ask = (
      <section className="ob-ask">
        <h1>
          <Said text="Where should your notes live?" />
        </h1>
        <p className="ob-sub">They are ordinary files on your computer. You can open them in any editor, with or without Lokus.</p>
        <div className="ob-list">
          <Choice option={{ id: "default", label: "In Documents, in a folder called Lokus", hint: "Recommended. We make it for you.", icon: "folder" }} index={0} on={!answers.folder} onPick={() => set({ folder: "" })} />
          <Choice
            option={{ id: "pick", label: answers.folder ? answers.folder.split("/").slice(-2).join(" / ") : "Somewhere else", hint: answers.folder ? "Chosen. Click to change." : "Choose a folder you already have", icon: "open" }}
            index={1}
            on={Boolean(answers.folder)}
            onPick={() => void pickFolder().then((path) => path && set({ folder: path }))}
          />
        </div>
      </section>
    );
  } else {
    ask = <Building answers={answers} onOpen={() => void finish()} />;
  }

  return (
    <div className="ob" data-step={step}>
      <header className="ob-top" data-tauri-drag-region>
        <span className="ob-dots" aria-label={`Step ${index + 1} of ${order.length}`}>
          {order.map((s, i) => (
            <i key={s} className={i < index ? "past" : i === index ? "now" : ""} />
          ))}
        </span>
        <button
          className="ob-quiet"
          title={muted ? "Turn sounds on" : "Turn sounds off"}
          onClick={() => {
            muteSounds(!muted);
            setMuted(!muted);
          }}
        >
          {muted ? "Sound off" : "Sound on"}
        </button>
        {step !== "building" && (
          <button className="ob-quiet" onClick={leaveOnboarding}>
            Skip setup
          </button>
        )}
      </header>
      <div className="ob-body" onClickCapture={(e) => performance.now() - arrivedAt.current < 350 && e.stopPropagation()}>
        <div className="ob-left" key={step}>
          {ask}
        </div>
      </div>
      {step !== "hello" && step !== "building" && (
        <footer className="ob-foot">
          <button className="link" onClick={() => go(index - 1)}>
            Back
          </button>
          <span />
          <button className="primary" disabled={!can} onClick={next}>
            Continue
          </button>
        </footer>
      )}
    </div>
  );
}
