import { Badge, FormSection, Toggle } from '../../components';
import { OnlineIcon } from '../../icons';
import { ConfigLoading } from '../../session';
import { useStatusOf } from '../../status';
import { useInstanceForm, type FormSpec } from './form';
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
      <FormSection
        title="Live player data"
        help="Installs a small mod from the manager into the server. Every second it reports each player's position, speed, health and blood, shown on Players → Online. Nothing is downloaded from Steam."
      >
        <Toggle label="Report live player data" checked={draft.enabled} onChange={(enabled) => patch({ enabled })} />
        <p className="hint">
          The mod runs inside the game process, so this is your choice to make: it adds a little work every second, and like any mod it can conflict with others. It takes
          effect at the next start; turning it off removes the mod at the next start. Players need nothing: it is a server-side mod.
        </p>
        <Progress />
      </FormSection>
    </SettingsForm>
  );
}
