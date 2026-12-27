import { createMemo, createSignal, For, Show } from 'solid-js';
import { aminoAcid, aminoAcidsByGroup, GROUP_ABOUT, GROUP_NAMES } from '../../learn/amino-acids';
import { useApp } from '../../state/app';
import { Button } from '../primitives/Button';
import { Sketch } from './Sketch';
import { Term } from './Term';

/** The twenty amino acids by property, where choosing one selects every one of them (E13-S4). */
export function AminoAcids(props: { item: string }) {
  const app = useApp();
  const [picked, setPicked] = createSignal('');
  const chosen = createMemo(() => aminoAcid(picked() || props.item));
  const groups = aminoAcidsByGroup();
  const select = (component: string) => {
    setPicked(component);
    void app.run(`select ${component.toLowerCase()}, resn ${component}`);
  };
  return (
    <>
      <section class="learn-part" aria-label="Amino acids">
        <h3>The twenty amino acids</h3>
        <p>
          Every protein is built from these, in the order its gene says. Choose one to select every
          one of them in what is loaded, then colour or show that selection.
        </p>
        <For each={groups}>
          {({ group, members }) => (
            <div class="learn-group">
              <h4>{GROUP_NAMES[group]}</h4>
              <p>{GROUP_ABOUT[group]}</p>
              <div class="learn-acids">
                <For each={members}>
                  {(acid) => (
                    <button
                      type="button"
                      class={[
                        'learn-acid',
                        { 'learn-acid-on': chosen()?.component === acid.component },
                      ]}
                      aria-pressed={chosen()?.component === acid.component ? 'true' : 'false'}
                      title={`${acid.name} — select every ${acid.short.toLowerCase()}`}
                      onClick={() => select(acid.component)}
                    >
                      <span class="learn-acid-code">{acid.code}</span>
                      <span class="learn-acid-name">{acid.short}</span>
                    </button>
                  )}
                </For>
              </div>
            </div>
          )}
        </For>
      </section>
      <Show when={chosen()}>
        {(acid) => (
          <section class="learn-part" aria-label={acid().name}>
            <h3>{acid().name}</h3>
            <p class="learn-codes">
              <span>{acid().component}</span>
              <span>{acid().code}</span>
              <span>{GROUP_NAMES[acid().group]}</span>
            </p>
            <Sketch
              drawing={acid().drawing}
              label={`Structure of ${acid().name}`}
              width={300}
              height={180}
            />
            <p>{acid().note}</p>
            <dl class="figures">
              <div>
                <dt>Weight</dt>
                <dd>{`${acid().weight.toFixed(1)} Da`}</dd>
              </div>
              <Show when={acid().pKa}>
                {(pKa) => (
                  <div>
                    <dt>Side-chain pKa</dt>
                    <dd>{pKa().toFixed(2)}</dd>
                  </div>
                )}
              </Show>
              <div>
                <dt>Hydropathy</dt>
                <dd>{acid().hydropathy.toFixed(1)}</dd>
              </div>
            </dl>
            <Show when={acid().pKa}>
              <p>
                Its side chain gives up or takes on a proton near that pH, so whether it is charged
                depends on where in the protein it sits. <Term name="binding-site" />
              </p>
            </Show>
            <div class="learn-actions">
              <Button
                onClick={() =>
                  void app.run(`select ${acid().component.toLowerCase()}, resn ${acid().component}`)
                }
              >
                {`Select every ${acid().short.toLowerCase()}`}
              </Button>
              <Button
                onClick={() =>
                  void app.run(
                    `show sticks, resn ${acid().component} and sidechain\ncolor #e5484d, resn ${acid().component}`,
                  )
                }
              >
                Show them as sticks
              </Button>
            </div>
          </section>
        )}
      </Show>
    </>
  );
}
