import { useState } from 'react';
import { messageOf, plural } from '../../../../../src/shared/format';
import type { EconomyFile, EconomyOverview, RefreshPreview, ShippedFile } from '../../../../../src/shared/types';
import { api } from '../../../api';
import { useAction } from '../../../async';
import { Badge, Button, ButtonLink, UploadButton } from '../../../components';
import { Dialog, useConfirm } from '../../../dialog';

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
  const open = shipped.filter((file) => !isReplaced(file));
  const replaced = shipped.filter(isReplaced);

  return (
    <>
      <div className="table-scroll">
        <table className="file-table">
          <thead>
            <tr>
              <th>File</th>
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
                </span>{' '}
                {!file.exists && <Badge tone="warn">File missing</Badge>}
              </td>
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
          {[...open, ...replaced].map((file) => (
            <tr key={file.path} className={isReplaced(file) ? 'replaced' : undefined}>
              <td>
                <span className="mono" title={file.path}>
                  {file.path}
                </span>{' '}
                {'type' in file &&
                  (file.replaced ? (
                    <Badge tone="muted" title="This mod's folder loads a list of your own of this kind">
                      Not used
                    </Badge>
                  ) : (
                    <Badge tone="warn">Not loaded</Badge>
                  ))}
              </td>
              {'type' in file ? (
                <>
                  <td>
                    <span className="tag">{file.type}</span>
                  </td>
                  <td className="num">–</td>
                  <td className="actions">
                    <Button variant="ghost" disabled={pending} onClick={() => void add(file.path)}>
                      Add
                    </Button>
                  </td>
                </>
              ) : (
                <td colSpan={3} className="warn-text">
                  Merge into <code>{file.mergeInto}</code> by hand
                </td>
              )}
            </tr>
          ))}
        </tbody>
        </table>
      </div>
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

/** "Add files": uploads the selected XML files one by one into a mod's folder, or into misc for null. */
export function AddFilesButton({ modId, onAdded }: { modId: string | null; onAdded: Changed }) {
  const { run, pending } = useAction();

  const upload = async (selected: File[]) => {
    /** The answer to the last file that went in */
    let latest: EconomyOverview | undefined;
    await run(async () => {
      const failed: string[] = [];
      for (const file of selected) {
        try {
          latest = await api.addEconomyFile(modId, file.name, await file.text());
        } catch (error) {
          failed.push(messageOf(error));
        }
      }
      if (failed.length > 0) throw new Error(failed.join(' '));
    }, `${plural(selected.length, 'file')} added`);
    // Also when some went in before one failed.
    if (latest) onAdded(latest);
  };

  return (
    <UploadButton variant="ghost" accept=".xml,text/xml" multiple disabled={pending} onFiles={(selected) => void upload(selected)}>
      Add files
    </UploadButton>
  );
}
