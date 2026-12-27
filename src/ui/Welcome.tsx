import { createSignal, For, Show } from 'solid-js';
import { useApp } from '../state/app';
import { EntrySearch, RecentEntries } from './EntrySearch';
import { FileButton } from './FileButton';
import { GALLERY } from './gallery';
import { Icon } from './primitives/Icon';

const when = (time: number) =>
  new Date(time).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** What the viewport shows while nothing is loaded. */
export function Welcome() {
  const app = useApp();
  const [searching, setSearching] = createSignal(false);
  return (
    <div class="welcome">
      <div class="welcome-body">
        <div class="welcome-open">
          <EntrySearch onSearching={setSearching} />
          <FileButton />
        </div>
        <Show when={!searching()}>
          <Show when={app.last()}>
            {(last) => (
              <section class="recent" aria-labelledby="last-heading">
                <h2 id="last-heading">Where you left off</h2>
                <ul class="entries">
                  <li>
                    <button type="button" onClick={() => void app.resume()}>
                      <Icon name="undo" />
                      <span class="entry-title">Go on with {last().title}</span>
                      <span class="entry-detail">{when(last().time)}</span>
                    </button>
                  </li>
                </ul>
              </section>
            )}
          </Show>
          <RecentEntries />
          <section aria-labelledby="gallery-heading">
            <h2 id="gallery-heading">Classic structures</h2>
            <ul class="gallery">
              <For each={GALLERY}>
                {(entry) => (
                  <li>
                    <button type="button" onClick={() => void app.open(entry.id)}>
                      <img
                        src={`${import.meta.env.BASE_URL}gallery/${entry.id}.webp`}
                        alt=""
                        width="320"
                        height="200"
                      />
                      <strong>{entry.name}</strong>
                      <span>{entry.about}</span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>
      </div>
    </div>
  );
}
