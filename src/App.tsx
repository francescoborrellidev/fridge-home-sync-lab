import { useEffect, useState } from 'react';
import { DevicePanel } from './components/DevicePanel.tsx';
import { registerServiceWorker } from './sw-register.ts';
import type { DeviceName } from './sync/device.ts';
import { alex, reset, sam, stageConflict, start, usesWorker } from './sync/lab.ts';

export function App() {
  const [shown, setShown] = useState<DeviceName>('alex');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [update, setUpdate] = useState<(() => void) | null>(null);

  useEffect(() => start(), []);
  useEffect(() => {
    // The dev server has no built files to cache.
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      registerServiceWorker((apply) => setUpdate(() => apply)).catch(() =>
        setMessage('Offline reload is unavailable: the service worker could not be installed.'),
      );
    }
  }, []);

  const run = (action: () => Promise<void>, doneText: string) => {
    setBusy(true);
    setMessage('');
    action()
      .then(() => setMessage(doneText))
      .catch((error: unknown) =>
        setMessage(`That did not work: ${error instanceof Error ? error.message : String(error)}`),
      )
      .finally(() => setBusy(false));
  };

  return (
    <>
      <header className="masthead">
        <div>
          <h1>Sync Lab</h1>
          <p>
            Two phones, one shopping list, unreliable signal.{' '}
            {usesWorker
              ? 'A demo: both phones are simulated here; the server is a Worker on your machine.'
              : 'A simulation: both phones and the server run inside this browser.'}
          </p>
        </div>
        <div className="demo-actions">
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() =>
              run(stageConflict, 'Conflict staged: Sam’s phone is asking which name to keep.')
            }
          >
            Reset and stage a conflict
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(reset, 'Demo reset to the sample list.')}
          >
            Reset demo
          </button>
        </div>
      </header>
      {update && (
        <p className="notice">
          A new version is ready.{' '}
          <button type="button" onClick={update}>
            Update and reload
          </button>
        </p>
      )}
      <p className="notice" role="status">
        {message}
      </p>
      <main>
        <nav className="switcher" aria-label="Phone to show">
          {[alex, sam].map((device) => (
            <button
              type="button"
              key={device.name}
              aria-pressed={shown === device.name}
              onClick={() => setShown(device.name)}
            >
              {device.name === 'alex' ? 'Alex’s phone' : 'Sam’s phone'}
            </button>
          ))}
        </nav>
        <div className="phones">
          <DevicePanel device={alex} owner="Alex" shown={shown === 'alex'} />
          <DevicePanel device={sam} owner="Sam" shown={shown === 'sam'} />
        </div>
      </main>
    </>
  );
}
