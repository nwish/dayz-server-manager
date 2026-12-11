import { useState } from 'react';
import { Badge, Button, FormSection, Toggle } from '../../components';
import { OnlineIcon } from '../../icons';
import { ConfigLoading } from '../../session';
import { useStatusOf } from '../../status';
import { useInstanceForm, type FormSpec } from './form';
import { LiveRawDialog } from './LiveRaw';
import { SettingsForm } from './SettingsForm';

interface LiveForm {
  enabled: boolean;
}

const LIVE: FormSpec<LiveForm> = {
  read: ({ liveData }) => ({ enabled: liveData.enabled }),
  write: (form, instance) => ({ ...instance, liveData: { enabled: form.enabled } }),
};

/** Where live data stands now, and what to do next, in words. */
function Progress() {
  const [viewing, setViewing] = useState(false);
  const status = useStatusOf(({ status }) => status && { live: status.live, liveOutdated: status.liveOutdated, state: status.state, restartNeeded: status.restartNeeded, reported: status.players.filter((player) => player.live).length, online: status.players.length });
  if (!status || status.live === 'off') return null;
  const running = status.state !== 'stopped';
  const [tone, text] =
    status.live === 'receiving'
      ? (['ok', `Receiving: ${status.reported} of ${status.online} online players reported`] as const)
      : status.live === 'stale'
        ? (['warn', 'The mod has stopped reporting. Check the server log for script errors.'] as const)
        : status.restartNeeded
          ? (['warn', 'Saved. The mod is installed at the next start: restart the server.'] as const)
          : running
            ? (['warn', 'Waiting for the mod to report. It begins once the game has loaded the mod.'] as const)
            : (['warn', 'Saved. Start the server to install the mod.'] as const);
  return (
    <>
      <p>
        <Badge tone={tone}>{status.live === 'receiving' ? 'Receiving' : 'Not receiving'}</Badge> {text}
      </p>
      {status.liveOutdated && (
        <p>
          <Badge tone="warn">Update available</Badge> The game runs an older version of the mod than this manager brings. <b>Restart the server</b> to update it.
        </p>
      )}
      {/* Anyone who may open this page may read the file: it needs the same permission as the map. */}
      <p>
        <Button variant="ghost" onClick={() => setViewing(true)}>
          View live data file
        </Button>
      </p>
      {viewing && <LiveRawDialog onClose={() => setViewing(false)} />}
    </>
  );
}

/** The bridge mod that reports live data from inside the game: opt-in, installed by the manager at the next start. */
export function LiveData() {
  const form = useInstanceForm(LIVE);
  const { draft, patch } = form;
  if (!draft) return <ConfigLoading />;

  return (
    <SettingsForm title="Live data" icon={OnlineIcon} {...form.props}>
      <FormSection title="Live player data">
        <p>
          Installs a small server mod that comes with the manager and reports what happens inside the game, once a second. Nothing is downloaded from Steam, and players need
          nothing.
        </p>
        <ul className="hints">
          <li>
            <b>Players → Online:</b> each player's position, speed, health and blood, and how long they have stood still. Spot who is driving, who is hurt and who is AFK.
          </li>
          <li>
            <b>Details</b> on a player: water, energy and body heat; bleeding, broken legs and illnesses such as cholera; damaged body zones; the weapon in hand with its
            rounds and attachments; stance, facing and altitude.
          </li>
          <li>
            <b>Overview → Game world:</b> the server's frame rate, the game's time of day, the weather and the wind.
          </li>
        </ul>
        <Toggle label="Report live player data" checked={draft.enabled} onChange={(enabled) => patch({ enabled })} />
        <p className="hint">
          The mod runs inside the game process, so this is your choice to make: it adds a little work every second, and like any mod it can conflict with others. It takes
          effect at the next start; turning it off removes the mod at the next start. Only Admins and Owners see the player data.
        </p>
        <Progress />
      </FormSection>
    </SettingsForm>
  );
}
