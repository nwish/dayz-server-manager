import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { MapInfo, TileDownload } from '../../../src/shared/types';
import { plural } from '../../../src/shared/format';
import { api } from '../api';
import { useAction, useLoad } from '../async';
import { Banner, Button, Card, Empty, ErrorBoundary, Loaded, Loading, ProgressBar } from '../components';
import { DownloadIcon, MapIcon } from '../icons';
import './Map.css';

// Leaflet loads only where the map is shown.
const MapView = lazy(() => import('./map/MapView'));

/** The map of the current mission with what its spawn files place on it. */
export function MapPage() {
  const info = useLoad(api.mapInfo);
  return (
    <div className="stack">
      <Loaded state={info}>{(data) => <MapCard info={data} onChanged={() => void info.reload()} />}</Loaded>
    </div>
  );
}

function MapCard({ info, onChanged }: { info: MapInfo; onChanged: () => void }) {
  const { map, tiles } = info;
  const data = useLoad(api.mapData, { key: info.mission });
  const [position, setPosition] = useState('');

  if (!map) {
    return (
      <Card title="Map" icon={MapIcon}>
        <Empty>
          The mission <code>{info.mission}</code> is not one of a map the manager knows.
        </Empty>
      </Card>
    );
  }

  return (
    <Card title={`Map: ${map.name}`} icon={MapIcon} actions={<span className="mono map-position">{position}</span>}>
      <TileSource info={info} onChanged={onChanged} />
      <Loaded state={data}>
        {(loaded) => (
          <>
            {loaded.problems.length > 0 && <Banner kind="warn">{loaded.problems.join('. ')}</Banner>}
            <ErrorBoundary>
              <Suspense fallback={<Loading />}>
                <MapView map={map} tiles={tiles} data={loaded} readout={setPosition} />
              </Suspense>
            </ErrorBoundary>
          </>
        )}
      </Loaded>
    </Card>
  );
}

/** What the tile download ended in, as a sentence. */
function outcome({ state, done, missing, failed, error }: TileDownload): string | null {
  if (state === 'done') return `${plural(done, 'tile')} downloaded${missing > 0 ? `, ${missing} missing at the source` : ''}${failed > 0 ? `, ${failed} failed` : ''}.`;
  if (state === 'cancelled') return 'The download was cancelled.';
  return state === 'failed' ? `The download stopped: ${error}` : null;
}

/** Where the map's pictures stand: what is kept, and the means to download the rest from the tile source. */
function TileSource({ info, onChanged }: { info: MapInfo; onChanged: () => void }) {
  const [running, setRunning] = useState(false);
  const status = useLoad(api.tileDownload, { every: running ? 1500 : undefined });
  const { run, pending } = useAction();
  const state = status.data?.state;
  const wasRunning = useRef(false);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  // While it runs the status is asked for often; once it ends, the info shows what is kept now.
  useEffect(() => {
    setRunning(state === 'running');
    if (wasRunning.current && state !== 'running') changed.current();
    wasRunning.current = state === 'running';
  }, [state]);

  const start = () => run(async () => status.setData(await api.startTileDownload()));
  const cancel = () => void run(async () => api.cancelTileDownload());
  const download = status.data;
  const kept = info.saved === 'all' ? 'All tiles of this map are saved on the manager.' : info.saved === 'some' ? 'Some tiles of this map are saved on the manager.' : null;

  if (download?.state === 'running') {
    return (
      <div className="map-tiles">
        <ProgressBar progress={{ step: `${download.done} of ${download.total} tiles`, percent: (download.done / download.total) * 100 }} label="Downloading tiles" />
        <span className="hint">{`Downloading tiles: ${download.done} of ${download.total}`}</span>
        <Button variant="ghost" disabled={pending} onClick={cancel}>
          Cancel
        </Button>
      </div>
    );
  }

  if (!info.source && !info.tiles) {
    return (
      <Banner kind="warn">
        There are no map pictures, so the map shows its grid only. Set <code>MAP_TILES_URL</code> to the address of your own map tiles, see the docs.
      </Banner>
    );
  }

  return (
    <div className="map-tiles">
      <span className="hint">{[kept, download && outcome(download)].filter(Boolean).join(' ') || 'Tiles are fetched from the tile source as the map is viewed.'}</span>
      {info.source && info.saved !== 'all' && (
        <Button variant="ghost" icon={DownloadIcon} disabled={pending} onClick={() => void start()}>
          Download all tiles
        </Button>
      )}
    </div>
  );
}
