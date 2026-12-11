import type { LiveWorld } from '../../../../src/shared/types';
import { Badge, Card } from '../../components';
import { MapIcon } from '../../icons';
import { useStatusOf } from '../../status';

/** Below this a server is struggling to keep up. */
const LOW_FPS = 20;

const compass = (heading: number): string => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(heading / 45) % 8]!;

const clock = ({ hour, minute }: LiveWorld) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
const date = ({ year, month, day }: LiveWorld) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** The weather in a few words, from what is falling and how much sky is covered. */
function sky({ overcast, rain, snow, fog }: LiveWorld): string {
  const parts: string[] = [];
  if (snow !== undefined && snow >= 5) parts.push(`snow ${Math.round(snow)}%`);
  if (rain !== undefined && rain >= 5) parts.push(`rain ${Math.round(rain)}%`);
  if (fog !== undefined && fog >= 5) parts.push(`fog ${Math.round(fog)}%`);
  const cover = overcast === undefined ? 'unknown' : overcast < 20 ? 'clear' : overcast < 60 ? 'partly cloudy' : 'overcast';
  return [cover, ...parts].join(', ');
}

/** The server's frame rate and the world it simulates: shown while the bridge mod reports them. */
export function WorldCard() {
  const world = useStatusOf(({ status }) => status?.liveWorld ?? null);
  if (!world) return null;

  return (
    <Card title="Game world" icon={MapIcon}>
      <dl className="facts">
        <div>
          <dt>Server frame rate</dt>
          <dd>
            {world.fps} fps {world.fps < LOW_FPS && <Badge tone="warn">Low</Badge>}
          </dd>
        </div>
        <div>
          <dt>Game time</dt>
          <dd>
            {clock(world)} <span className="hint">{world.night ? 'night' : 'day'}, {date(world)}</span>
          </dd>
        </div>
        <div>
          <dt>Weather</dt>
          <dd>{sky(world)}</dd>
        </div>
        {world.windSpeed !== undefined && (
          <div>
            <dt>Wind</dt>
            <dd>
              {world.windSpeed.toFixed(1)} m/s
              {world.windHeading !== undefined && world.windSpeed >= 0.5 && <span className="hint"> toward {compass(world.windHeading)}</span>}
            </dd>
          </div>
        )}
      </dl>
    </Card>
  );
}
