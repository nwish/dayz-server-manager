import { lazy, Suspense, useState } from 'react';
import type { MapInfo } from '../../../src/shared/types';
import { api } from '../api';
import { useLoad } from '../async';
import { Banner, Card, Empty, ErrorBoundary, Loaded, Loading } from '../components';
import { MapIcon } from '../icons';
import './Map.css';

// Leaflet loads only where the map is shown.
const MapView = lazy(() => import('./map/MapView'));

/** The map of the current mission with what its spawn files place on it. */
export function MapPage() {
  const info = useLoad(api.mapInfo);
  return (
    <div className="stack">
      <Loaded state={info}>{(data) => <MapCard info={data} />}</Loaded>
    </div>
  );
}

function MapCard({ info }: { info: MapInfo }) {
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
      {!tiles && (
        <Banner kind="warn">
          There is no tile source, so the map shows its grid only. Set <code>MAP_TILES_URL</code> to the address of your own map tiles, see the docs.
        </Banner>
      )}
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
