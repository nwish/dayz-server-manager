import { api } from '../../api';
import { useLoad } from '../../async';
import { Button, Loaded } from '../../components';
import { Dialog } from '../../dialog';
import { formatDateTime } from '../../format';

/** The mod writes one line; indented it can be read. Text that is not JSON, such as a file caught mid-write, stays as it is. */
function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** `profiles/DZMBridge/live.json` as the mod last wrote it, for checking what it reports. */
export function LiveRawDialog({ onClose }: { onClose: () => void }) {
  const file = useLoad(() => api.liveRaw(), { key: 'live-raw' });
  return (
    <Dialog title="Live data file" wide onClose={onClose}>
      <p className="hint">profiles/DZMBridge/live.json{file.data && `, written ${formatDateTime(file.data.modifiedAt)}`}. It holds the positions of everyone online.</p>
      <Loaded state={file}>{({ text }) => <pre className="live-raw mono">{pretty(text)}</pre>}</Loaded>
      <div className="row right">
        <Button onClick={() => void file.reload()}>Refresh</Button>
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}
