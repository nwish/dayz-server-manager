import { useState } from 'react';
import { messageOf, plural } from '../../../../../src/shared/format';
import type { EconomyFile, EconomyOverview, RefreshPreview, ShippedFile } from '../../../../../src/shared/types';
import { api } from '../../../api';
import { useAction } from '../../../async';
import { Badge, Button, ButtonLink, UploadButton } from '../../../components';
import { Dialog, useConfirm } from '../../../dialog';
import { useConfig } from '../../../session';
import { ShippedPreviewDialog, UploadPreviewDialog, type PickedFile } from './Preview';

/** After a change: takes the overview it answered with, or without one loads it again. */
export type Changed = (overview?: EconomyOverview) => void;

const fileName = (path: string) => path.split('/').at(-1)!;

/** A shipped list the mod's own list of that type replaces: shown, but nothing to act on. */
export const isReplaced = (file: ShippedFile) => 'type' in file && file.replaced;

interface FileTableProps {
  /** The folder the registered files lie in */
  folder: string;
  files: EconomyFile[];
  /** The mod whose download ships `shipped` */
  modId?: string;
  /** Files of the mod's download that are not added */
  shipped?: ShippedFile[];
  onChanged: Changed;
}

/**
 * The registered files of a folder, then what the mod ships and does not load. What needs
 * attention is in the warning colour: a missing file, a shipped one not loaded or to merge by hand.
 * Shipped lists the mod's own list replaces come last, muted.
 */
export function FileTable({ folder, files, modId, shipped = [], onChanged }: FileTableProps) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const { reload: reloadConfig } = useConfig();
  const [viewing, setViewing] = useState<string | null>(null);
  // Files marked as not used are left out of the table, so it shows what there still is to decide on.
  const [showUnused, setShowUnused] = useState(false);
  const [preview, setPreview] = useState<{ file: EconomyFile; shippedPath: string; preview: RefreshPreview } | null>(null);

  // A file that exists is deleted; a missing one only loses its entry in cfgeconomycore.xml.
  const remove = async (file: EconomyFile) => {
    const path = (
      <code>
        {folder}/{file.name}
      </code>
    );
    const confirmed = await confirm(
      file.exists
        ? { title: 'Delete this economy file?', message: <>{path} is deleted and unregistered from cfgeconomycore.xml.</>, action: 'Delete', danger: true }
        : { title: 'Remove this entry?', message: <>{path} is unregistered from cfgeconomycore.xml.</>, action: 'Remove' },
    );
    if (confirmed && (await run(() => api.removeEconomyFile(folder, file.name), file.exists ? 'File deleted' : 'Entry removed'))) onChanged();
  };

  const add = async (path: string) => {
    if (modId) await run(async () => onChanged(await api.addShippedFile(modId, path)), `${fileName(path)} added`);
  };
  const mark = async (path: string, unused: boolean) => {
    if (!modId) return;
    const marked = await run(async () => onChanged(await api.setEconomyFileUnused(modId, path, unused)), `${fileName(path)} ${unused ? 'marked as not used' : 'used again'}`);
    // The mark is kept in content.yaml: without its new revision, the next save of a content form would be refused.
    if (marked) await reloadConfig();
  };
  const refresh = async (file: EconomyFile) => {
    if (!modId) return;
    const shippedFile = shippedByName.get(file.name.toLowerCase());
    if (!shippedFile) return;
    // Preview first: what the merge would do, entry by entry, before anything is written.
    try {
      setPreview({ file, shippedPath: shippedFile.path, preview: await api.previewRefreshFile(modId, shippedFile.path) });
    } catch (cause) {
      await run(async () => {
        throw cause;
      }, `${file.name} preview failed`);
    }
  };
  const applyRefresh = async () => {
    if (!preview || !modId) return;
    const { file, shippedPath } = preview;
    setPreview(null);
    await run(async () => onChanged(await api.refreshShippedFile(modId, shippedPath)), `${file.name} refreshed`);
  };
  // The download's copy of a loaded file, matched by file name: what a refresh would take.
  const shippedByName = new Map(shipped.map((file) => [fileName(file.path).toLowerCase(), file]));
  const open = shipped.filter((file) => !file.unused && !isReplaced(file));
  const replaced = shipped.filter((file) => !file.unused && isReplaced(file));
  const unused = shipped.filter((file) => file.unused);
  const listed = [...open, ...replaced, ...(showUnused ? unused : [])];

  return (
    <>
      <div className="table-scroll" hidden={files.length === 0 && listed.length === 0 && unused.length > 0}>
        <table className="file-table">
          <thead>
            <tr>
              <th>File</th>
              <th>Status</th>
              <th>Kind</th>
              <th className="num">Entries</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {files.map((file, index) => (
              <tr key={`${file.name}-${index}`}>
                <td>
                  <span className="mono" title={file.path}>
                    {file.name}
                  </span>
                </td>
                <td>{file.exists ? <Badge tone="ok">Loaded</Badge> : <Badge tone="warn">File missing</Badge>}</td>
                <td>
                  <span className="tag">{file.type}</span>
                </td>
                <td className="num">{file.entries ?? '–'}</td>
                <td className="actions">
                  {file.exists && (
                    <ButtonLink variant="ghost" href={`#/config/files?path=${encodeURIComponent(file.path)}`}>
                      Open
                    </ButtonLink>
                  )}
                  {file.exists && modId && shippedByName.has(file.name.toLowerCase()) && (
                    <Button variant="ghost" disabled={pending} onClick={() => void refresh(file)}>
                      Refresh
                    </Button>
                  )}
                  <Button variant={file.exists ? 'ghost-danger' : 'ghost'} disabled={pending} onClick={() => void remove(file)}>
                    {file.exists ? 'Delete' : 'Remove'}
                  </Button>
                </td>
              </tr>
            ))}
            {listed.map((file) => (
              <tr key={file.path} className={file.unused || isReplaced(file) ? 'replaced' : undefined}>
                <td>
                  <span className="mono" title={file.path}>
                    {file.path}
                  </span>
                </td>
                {file.unused ? (
                  <>
                    <td>
                      <Badge tone="muted" title="Hidden from the list unless you show these files">
                        Not used
                      </Badge>
                    </td>
                    <td>
                      <span className="tag">{'type' in file ? file.type : 'merge'}</span>
                    </td>
                    <td className="num">{'type' in file ? (file.entries ?? '–') : '–'}</td>
                    <td className="actions">
                      <Button variant="ghost" onClick={() => setViewing(file.path)}>
                        View
                      </Button>
                      <Button variant="ghost" disabled={pending} onClick={() => void mark(file.path, false)}>
                        Use again
                      </Button>
                    </td>
                  </>
                ) : 'type' in file ? (
                  <>
                    <td>
                      {file.replaced ? (
                        <Badge tone="muted" title="This mod's folder loads a list of your own of this kind">
                          Replaced
                        </Badge>
                      ) : (
                        <Badge tone="warn">Not loaded</Badge>
                      )}
                    </td>
                    <td>
                      <span className="tag">{file.type}</span>
                    </td>
                    <td className="num">{file.entries ?? '–'}</td>
                    <td className="actions">
                      <Button variant="ghost" onClick={() => setViewing(file.path)}>
                        View
                      </Button>
                      <Button variant="ghost" disabled={pending} onClick={() => void add(file.path)}>
                        Add
                      </Button>
                      <Button variant="ghost" disabled={pending} onClick={() => void mark(file.path, true)}>
                        Not used
                      </Button>
                    </td>
                  </>
                ) : (
                  <>
                    <td />
                    <td colSpan={2} className="warn-text">
                      Merge into <code>{file.mergeInto}</code> by hand
                    </td>
                    <td className="actions">
                      <Button variant="ghost" onClick={() => setViewing(file.path)}>
                        View
                      </Button>
                      <Button variant="ghost" disabled={pending} onClick={() => void mark(file.path, true)}>
                        Not used
                      </Button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {viewing !== null && modId && (
          <ShippedPreviewDialog
            modId={modId}
            path={viewing}
            onAdd={() => {
              setViewing(null);
              void add(viewing);
            }}
            onClose={() => setViewing(null)}
          />
        )}
      </div>
      {unused.length > 0 && (
        <Button variant="ghost" aria-expanded={showUnused} onClick={() => setShowUnused(!showUnused)}>
          {showUnused ? '▾' : '▸'} {unused.length} not used
        </Button>
      )}
      {preview && (
        <RefreshPreviewDialog
          file={preview.file}
          shippedPath={preview.shippedPath}
          preview={preview.preview}
          pending={pending}
          onApply={() => void applyRefresh()}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}

/**
 * What a refresh would do, entry by entry, before anything is written: untouched entries take
 * the download's version, edited ones are kept, new ones are added, dropped ones are removed.
 * Conflicts are both sides changing the same entry, where the loaded version wins.
 */
function RefreshPreviewDialog({
  file,
  shippedPath,
  preview,
  pending,
  onApply,
  onClose,
}: {
  file: EconomyFile;
  shippedPath: string;
  preview: RefreshPreview;
  pending: boolean;
  onApply: () => void;
  onClose: () => void;
}) {
  const label: Record<RefreshPreview['changes'][number]['action'], string> = {
    update: 'Update',
    keep: 'Keep',
    add: 'Add',
    remove: 'Remove',
  };
  return (
    <Dialog title={`Refresh ${file.name}?`} wide onClose={onClose}>
      <div className="dialog-message">
        Merging <code>{shippedPath}</code> into <code>{file.path}</code>, entry by entry. Nothing is written until you apply it.
        {!preview.hasBaseline && ' No snapshot of what was first loaded exists, so no entry is replaced — only new ones are added.'}
      </div>
      <p>
        {preview.updated} to update, {preview.added} to add, {preview.removed} to remove, {preview.kept} kept
        {preview.conflicts > 0 && `, ${preview.conflicts} conflict${preview.conflicts === 1 ? '' : 's'} (your version wins)`}
      </p>
      <div className="table-scroll">
        <table className="file-table">
          <thead>
            <tr>
              <th>Entry</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {preview.changes.map((change) => (
              <tr key={change.name}>
                <td>
                  <span className="mono">{change.name}</span>
                </td>
                <td>
                  <Badge tone={change.action === 'update' ? 'warn' : change.action === 'add' ? 'ok' : change.action === 'remove' ? 'error' : 'muted'}>{label[change.action]}</Badge>
                  {change.conflict && <span className="warn-text"> — both sides changed it, yours kept</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row right">
        <Button data-autofocus disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" disabled={pending} onClick={onApply}>
          Apply refresh
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * "Add files": reads the selected XML files in the browser and shows them in a preview, where the
 * ones that would work are added one by one into a mod's folder, or into misc for null.
 */
export function AddFilesButton({ modId, onAdded }: { modId: string | null; onAdded: Changed }) {
  const { run, pending } = useAction();
  const [picked, setPicked] = useState<PickedFile[] | null>(null);

  const upload = async (selected: PickedFile[]) => {
    /** The answer to the last file that went in */
    let latest: EconomyOverview | undefined;
    await run(async () => {
      const failed: string[] = [];
      for (const file of selected) {
        try {
          latest = await api.addEconomyFile(modId, file.name, file.content);
        } catch (error) {
          failed.push(messageOf(error));
        }
      }
      if (failed.length > 0) throw new Error(failed.join(' '));
    }, `${plural(selected.length, 'file')} added`);
    // Also when some went in before one failed.
    if (latest) onAdded(latest);
    // Closed in any case: a failure is a toast, and what went in is no longer what the previews showed.
    setPicked(null);
  };

  return (
    <>
      <UploadButton
        variant="ghost"
        accept=".xml,text/xml"
        multiple
        disabled={pending}
        onFiles={(selected) => void Promise.all(selected.map(async (file) => ({ name: file.name, content: await file.text() }))).then(setPicked)}
      >
        Add files
      </UploadButton>
      {picked && <UploadPreviewDialog modId={modId} files={picked} pending={pending} onAdd={(files) => void upload(files)} onClose={() => setPicked(null)} />}
    </>
  );
}
