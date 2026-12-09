import { lazy, Suspense, useState } from 'react';
import type { MapInfo } from '../../../src/shared/types';
import { api } from '../api';
import { useAction, useLoad } from '../async';
import { Banner, Card, Empty, ErrorBoundary, Loaded, Loading, UploadButton } from '../components';
import { MapIcon } from '../icons';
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
      <MapPictures info={info} onChanged={onChanged} />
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

/** Where the map's pictures stand, and the means to upload a map package of this map. */
function MapPictures({ info, onChanged }: { info: MapInfo; onChanged: () => void }) {
  const { run, pending } = useAction();
  const upload = async (file: File) => {
    if (await run(() => api.uploadMapTiles(file), 'Map package uploaded')) onChanged();
  };
  const hint = pending
    ? 'Unpacking the map package…'
    : info.tiles
      ? 'The map is drawn over the tiles of an uploaded map package.'
      : 'No map package of this map is uploaded, so the map shows its grid only.';

  return (
    <div className="map-tiles">
      <span className="hint">{hint}</span>
      <UploadButton accept=".gz,.tgz,application/gzip" disabled={pending} onFiles={([file]) => void upload(file!)}>
        Upload map package
      </UploadButton>
    </div>
  );
}
