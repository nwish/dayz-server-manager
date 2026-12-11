import type { ReactNode } from 'react';
import { LIVE_BODY_ZONES, type LiveDetails, type LiveEffect, type LivePlayer, type Player } from '../../../../src/shared/types';
import { Badge, Button, type Tone } from '../../components';
import { Dialog } from '../../dialog';
import { useStatusOf } from '../../status';
import { placeLabel } from './place';

/** The conditions in words, as the mod names them. */
const EFFECTS: Record<LiveEffect, { label: string; tone: Tone }> = {
  cholera: { label: 'Cholera', tone: 'error' },
  influenza: { label: 'Influenza', tone: 'error' },
  cold: { label: 'Common cold', tone: 'warn' },
  salmonella: { label: 'Salmonella', tone: 'error' },
  pneumonia: { label: 'Pneumonia', tone: 'error' },
  poisoning: { label: 'Poisoned', tone: 'error' },
  hemolytic: { label: 'Hemolytic reaction', tone: 'error' },
  brain: { label: 'Brain disease', tone: 'error' },
  fever: { label: 'Fever', tone: 'warn' },
  burning: { label: 'Burning', tone: 'error' },
  hungry: { label: 'Hungry', tone: 'warn' },
  thirsty: { label: 'Thirsty', tone: 'warn' },
  brokenArms: { label: 'Broken arms', tone: 'warn' },
  infection: { label: 'Infected wound', tone: 'warn' },
  contaminated: { label: 'Contaminated area', tone: 'error' },
};

/** The game's stance number (0 to 2, plus 3 when the weapon is raised) and pace, in words. */
function stanceLabel({ stance, movement, swimming, inVehicle }: LiveDetails): string {
  if (inVehicle) return 'In a vehicle';
  if (swimming) return 'Swimming';
  if (stance === undefined || stance < 0) return '-';
  const posture = ['Standing', 'Crouching', 'Prone'][stance % 3];
  const pace = movement === undefined ? undefined : [undefined, 'walking', 'running', 'sprinting', 'running'][movement];
  return [posture, pace, stance >= 3 && 'weapon raised'].filter(Boolean).join(', ');
}

/** A bearing in degrees (0 north, 90 east) as a compass point. */
const compass = (heading: number): string => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(heading / 45) % 8]!;

/** How long a player has stood still: nothing under a minute. */
function idleLabel(seconds: number): string {
  if (seconds < 60) return 'Active';
  return seconds < 3600 ? `Idle ${Math.floor(seconds / 60)} min` : `Idle ${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
}

/** Where a heat comfort of -100 (freezing) to 100 (hot) lies, in words. */
function heatLabel(heat: number): string {
  if (heat < -60) return 'Freezing';
  if (heat < -20) return 'Cold';
  if (heat <= 20) return 'Comfortable';
  if (heat <= 60) return 'Warm';
  return 'Hot';
}

/** A value of a range as a bar; the tone says how it stands (a low need is a warning). */
function Meter({ label, percent, tone }: { label: string; percent: number; tone: Tone }) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div className="stat-row">
      <span>{label}</span>
      <div className={`progress-bar tone-${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)}>
        <span style={{ width: `${clamped}%` }} />
      </div>
      <span className="num">{Math.round(clamped)}%</span>
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="stat-row plain">
    <span>{label}</span>
    <span className="stat-value">{children}</span>
  </div>
);

/** How a need stands: it runs out, so the low end warns. */
const need = (percent: number): Tone => (percent < 15 ? 'error' : percent < 35 ? 'warn' : 'ok');

function Body({ player, live }: { player: Player; live: LivePlayer }) {
  const { details } = live;
  const place = placeLabel(details);
  return (
    <div className="stat-columns">
      <section className="stat-group">
        <h3>Vitals</h3>
        <Meter label="Health" percent={live.health} tone={need(live.health)} />
        <Meter label="Blood" percent={live.blood / 50} tone={need(live.blood / 50)} />
        <Meter label="Shock" percent={live.shock} tone="info" />
      </section>

      {details ? (
        <>
          <section className="stat-group">
            <h3>Needs</h3>
            <Meter label="Water" percent={details.water} tone={need(details.water)} />
            <Meter label="Energy" percent={details.energy} tone={need(details.energy)} />
            <Meter label="Stamina" percent={details.stamina} tone={need(details.stamina)} />
          </section>

          <section className="stat-group">
            <h3>Condition</h3>
            <Row label="Body heat">{heatLabel(details.heat)}</Row>
            <Row label="Bleeding">{details.bleeding > 0 ? `${details.bleeding} open ${details.bleeding === 1 ? 'wound' : 'wounds'}` : 'No'}</Row>
            <Row label="Broken legs">{details.brokenLegs ? 'Yes' : 'No'}</Row>
            <Row label="Unconscious">{details.unconscious ? 'Yes' : 'No'}</Row>
            {details.toxicity > 0 && <Row label="Toxicity">{Math.round(details.toxicity)}%</Row>}
            <Row label="In hands">
              {details.hands ? (
                <>
                  {details.hands}
                  {details.handsHealth !== undefined && ` (${Math.round(details.handsHealth)}%)`}
                  {details.ammo !== undefined && `, ${details.ammo} ${details.ammo === 1 ? 'round' : 'rounds'}${details.chambered ? ', one chambered' : ''}`}
                </>
              ) : (
                'Nothing'
              )}
            </Row>
            {details.mounted && details.mounted.length > 0 && <Row label="Mounted">{details.mounted.join(', ')}</Row>}
            <Row label="Illness">
              {details.effects.length === 0 ? (
                'None'
              ) : (
                <span className="row wrap">
                  {details.effects.map((effect) => (
                    <Badge key={effect} tone={EFFECTS[effect].tone}>
                      {EFFECTS[effect].label}
                    </Badge>
                  ))}
                </span>
              )}
            </Row>
          </section>

          {details.zones && (
            <section className="stat-group">
              <h3>Body</h3>
              {details.zones.every((zone) => zone === null || zone >= 99.5) ? (
                <p className="hint">All zones unhurt</p>
              ) : (
                details.zones.map((zone, index) => (zone === null || zone >= 99.5 ? null : <Meter key={LIVE_BODY_ZONES[index]} label={LIVE_BODY_ZONES[index]!} percent={zone} tone={need(zone)} />))
              )}
            </section>
          )}

          {(details.airTemp !== undefined || details.wet !== undefined || details.indoors !== undefined) && (
            <section className="stat-group">
              <h3>Surroundings</h3>
              {details.airTemp !== undefined && <Row label="Air">{Math.round(details.airTemp)} °C</Row>}
              {details.wet !== undefined && <Row label="Wet">{details.wet ? 'Yes' : 'No'}</Row>}
              {details.indoors !== undefined && <Row label="Under a roof">{details.indoors ? 'Yes' : 'No'}</Row>}
            </section>
          )}
        </>
      ) : (
        <p className="hint">This version of the mod in the game does not report needs or condition. Restart the server to install the current one.</p>
      )}

      <section className="stat-group">
        <h3>Movement</h3>
        <Row label="Position">
          {Math.round(live.x)} / {Math.round(live.z)}
          {details?.altitude !== undefined && `, altitude ${Math.round(details.altitude)} m`}
        </Row>
        {place && (
          <Row label="Location">
            {place.label} <span className="hint">{place.distance} away</span>
          </Row>
        )}
        {details?.heading !== undefined && (
          <Row label="Facing">
            {compass(details.heading)} ({Math.round(details.heading)}°)
          </Row>
        )}
        {details && (details.stance !== undefined || details.swimming || details.inVehicle) && <Row label="Stance">{stanceLabel(details)}</Row>}
        <Row label="Speed">{live.speed < 1 ? 'Standing' : `${Math.round(live.speed)} km/h`}</Row>
        {details?.idle !== undefined && <Row label="Activity">{idleLabel(details.idle)}</Row>}
        <Row label="Online since">{new Date(player.since).toLocaleTimeString()}</Row>
      </section>
    </div>
  );
}

/** The live stats of one player online, kept current while the window is open. */
export function Stats({ guid, onClose }: { guid: string; onClose: () => void }) {
  const stale = useStatusOf(({ status }) => status?.live === 'stale');
  const player = useStatusOf(({ status }) => status?.players.find((candidate) => candidate.guid === guid));
  return (
    <Dialog title={player ? `${player.name}` : 'Player'} onClose={onClose}>
      {stale && <p className="hint">The mod has stopped reporting: these are the last values.</p>}
      {!player ? <p className="hint">The player has left.</p> : player.live ? <Body player={player} live={player.live} /> : <p className="hint">The mod has not reported this player yet.</p>}
      <div className="row right">
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}
