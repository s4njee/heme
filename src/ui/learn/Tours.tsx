import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import { titled } from '../../analysis/names';
import { type Tour, type TourStep, stepCommands, tour, tours } from '../../learn/tours';
import { useApp } from '../../state/app';
import { type Answers, keepAnswers, narratedIn, readAnswers } from '../../state/learn';
import { CLICKED } from '../../state/picking';
import { count } from '../../util/text';
import { ask } from '../analysis/asked';
import { downloadFile } from '../download';
import { Button } from '../primitives/Button';

/** Tours Heme ships, tours an instructor wrote, and the worksheet that goes with them. */
export function Tours(props: { item: string; worksheet?: boolean }) {
  const app = useApp();
  const [opened, setOpened] = createSignal<string | null>(null);
  // `tour dna` opens that one, whatever was opened here before.
  createEffect(
    () => app.learning(),
    () => {
      setOpened(null);
    },
    { defer: true },
  );
  const chosen = () => {
    const id = opened() ?? props.item;
    return id ? tour(id) : null;
  };
  const lesson = createMemo(() =>
    narratedIn(
      new Map(app.scenes().map((one) => [one.key, { note: one.note, picture: one.picture }])),
    ),
  );
  return (
    <Show
      when={chosen()}
      keyed
      fallback={<Chooser onOpen={setOpened} made={lesson().length} worksheet={!!props.worksheet} />}
    >
      {(one) => <Player tour={one} onLeave={() => setOpened('')} />}
    </Show>
  );
}

function Chooser(props: { onOpen: (id: string) => void; made: number; worksheet: boolean }) {
  const app = useApp();
  return (
    <div class={['learn-chooser', { 'learn-chooser-worksheet': props.worksheet }]}>
      <section class="learn-part learn-own" aria-label="Your own tour">
        <h3>{props.worksheet ? 'Worksheet' : 'A tour of your own'}</h3>
        <Show
          when={props.made > 0}
          fallback={
            <p>
              Set up a view, store it as a scene, then put a title and a few sentences on it with
              “narrate 001, Title, Text”. Each narrated scene becomes a step. “question 001, text,
              Why…?” asks something at it. Share the result with “share” for a link, or “save
              lesson.heme” for a file.
            </p>
          }
        >
          <Lesson />
        </Show>
      </section>
      <section class="learn-part" aria-label="Guided tours">
        <h3>Guided tours</h3>
        <p>
          Each tour is a handful of scenes with something to read at every one. Heme loads what it
          needs; every step is made of ordinary commands, so you can stop at any point and carry on
          by hand.
        </p>
        <ul class="learn-tours">
          <For each={tours()}>
            {(one) => (
              <li>
                <button type="button" onClick={() => props.onOpen(one.id)}>
                  <span class="learn-tour-title">{one.title}</span>
                  <span class="learn-tour-about">{one.about}</span>
                  <span class="learn-tour-detail">
                    {`${count(one.steps.length, 'step')} · ${one.entries.join(', ')}`}
                  </span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </section>
      <section class="learn-part" aria-label="Getting started">
        <h3>Getting started</h3>
        <p>
          Six short steps about turning the structure, selecting, showing and colouring. It takes
          about two minutes, and you can leave it at any point.
        </p>
        <Button onClick={() => app.walk(true)}>Walk me through Heme</Button>
      </section>
      <Show when={app.objects().length === 0}>
        <p class="learn-hint">Nothing is loaded yet — a tour will fetch what it needs.</p>
      </Show>
    </div>
  );
}

/** Playing a tour Heme ships. */
function Player(props: { tour: Tour; onLeave: () => void }) {
  const app = useApp();
  const [at, setAt] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const step = (): TourStep => props.tour.steps[at()]!;
  const names = () => [
    ...app.interactions().map(({ name }) => name),
    ...app.densities().map(({ name }) => name),
    ...app.measurements().map(({ name }) => name),
  ];

  async function show(index: number) {
    const next = props.tour.steps[index];
    if (!next || busy()) return;
    setBusy(true);
    setAt(index);
    try {
      const missing = props.tour.entries.filter(
        (code) => !app.objects().some(({ name }) => name.toUpperCase() === code),
      );
      for (const code of missing) await app.open(code);
      await app.run(stepCommands(next, names()).join('\n'));
    } finally {
      setBusy(false);
    }
  }
  onSettled(() => {
    void show(0);
  });

  return (
    <section class="learn-part learn-tour" aria-label={props.tour.title}>
      <header class="learn-card-head">
        <h3>{props.tour.title}</h3>
        <Button onClick={() => props.onLeave()}>All tours</Button>
      </header>
      <p class="learn-tour-about">{props.tour.about}</p>
      <ol class="learn-steps">
        <For each={props.tour.steps}>
          {(one, index) => (
            <li>
              <button
                type="button"
                class={['learn-step', { 'learn-step-on': index() === at() }]}
                aria-current={index() === at() ? 'step' : undefined}
                onClick={() => void show(index())}
              >
                <span class="learn-step-number">{String(index() + 1)}</span>
                <span class="learn-step-title">{one.title}</span>
              </button>
              <Show when={index() === at()}>
                <p class="learn-step-text">{step().text}</p>
              </Show>
            </li>
          )}
        </For>
      </ol>
      <div class="learn-actions">
        <Button disabled={at() === 0 || busy()} onClick={() => void show(at() - 1)}>
          Back
        </Button>
        <Button
          primary
          disabled={at() >= props.tour.steps.length - 1 || busy()}
          onClick={() => void show(at() + 1)}
        >
          Next
        </Button>
      </div>
      <p class="learn-hint">
        {`Step ${at() + 1} of ${props.tour.steps.length}. Everything a step does is in the log, and undo takes it back.`}
      </p>
    </section>
  );
}

/** The narrated scenes of this session, played in order, with the questions answered (E13-S13). */
function Lesson() {
  const app = useApp();
  const steps = createMemo(() =>
    narratedIn(
      new Map(app.scenes().map((one) => [one.key, { note: one.note, picture: one.picture }])),
    ),
  );
  const title = () => app.lesson() || 'Lesson';
  const [answers, setAnswers] = createSignal<Answers>(readAnswers(title()));
  createEffect(
    () => title(),
    (name) => {
      setAnswers(readAnswers(name));
    },
    { defer: true },
  );
  const [at, setAt] = createSignal(0);
  const step = () => steps()[Math.min(at(), steps().length - 1)];
  const answerOf = (key: string) => answers()[key] ?? '';
  const answer = (key: string, text: string) => {
    const next = { ...answers(), [key]: text };
    setAnswers(next);
    keepAnswers(title(), next);
  };
  /** What the student clicked, as a name they would write themselves. */
  const clicked = createMemo(() => {
    const has = app.selections().some(({ name, atoms }) => name === CLICKED && atoms > 0);
    if (!has) return '';
    const [residue] = ask(app, (engine) => engine.residues(CLICKED)).value ?? [];
    return residue
      ? `${titled(residue.residueName)} ${residue.residueNumber} of chain ${residue.chain}`
      : '';
  });

  function save() {
    const lines = [
      title(),
      '',
      ...steps().flatMap(({ key, note }) =>
        note.question
          ? [
              `${note.title || key}`,
              `Q: ${note.question.prompt}`,
              `A: ${answerOf(key) || '(not answered)'}`,
              '',
            ]
          : [],
      ),
      `Answered in Heme on ${new Date().toLocaleDateString('en-GB')}. Nothing was sent anywhere.`,
    ];
    downloadFile(
      `${title()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')}-answers.txt`,
      new Blob([lines.join('\n')], { type: 'text/plain' }),
    );
  }

  return (
    <>
      <h4>{title()}</h4>
      <p class="learn-hint">
        {`${count(steps().length, 'narrated scene')}. Answers stay in this browser; nothing is sent anywhere.`}
      </p>
      <ol class="learn-steps">
        <For each={steps()}>
          {(one, index) => (
            <li>
              <button
                type="button"
                class={['learn-step', { 'learn-step-on': index() === at() }]}
                onClick={() => {
                  setAt(index());
                  void app.run(`scene ${one.key}, recall`);
                }}
              >
                <span class="learn-step-number">{String(index() + 1)}</span>
                <span class="learn-step-title">{one.note.title || one.key}</span>
              </button>
            </li>
          )}
        </For>
      </ol>
      <Show when={step()}>
        {(one) => (
          <div class="learn-lesson-step">
            <p>{one().note.text}</p>
            <Show when={one().note.question}>
              {(question) => (
                <div class="learn-question">
                  <p>{question().prompt}</p>
                  <Show
                    when={question().kind === 'text'}
                    fallback={
                      <div class="learn-actions">
                        <Button disabled={!clicked()} onClick={() => answer(one().key, clicked())}>
                          {clicked() ? `Answer: ${clicked()}` : 'Click the residue in the view'}
                        </Button>
                        <Show when={answerOf(one().key)}>
                          {(text) => <span class="learn-answer">{text()}</span>}
                        </Show>
                      </div>
                    }
                  >
                    <textarea
                      aria-label={question().prompt}
                      rows="3"
                      value={answerOf(one().key)}
                      onInput={(event) => answer(one().key, event.currentTarget.value)}
                    />
                  </Show>
                </div>
              )}
            </Show>
          </div>
        )}
      </Show>
      <div class="learn-actions">
        <Button onClick={() => void app.run('share')}>Share as a link</Button>
        <Button onClick={() => void app.run('save lesson.heme')}>Save as a file</Button>
        <Show when={steps().some(({ note }) => note.question)}>
          <Button onClick={save}>Save my answers</Button>
        </Show>
      </div>
    </>
  );
}
