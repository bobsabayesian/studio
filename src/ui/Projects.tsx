import { useCallback, useEffect, useState } from 'react';
import { cleanCode, newCode } from '../../worker/projects';
import { deleteSaved, listSaved, type Listed } from '../project/api';
import { listWorkspaces, myWorkspace, nameWorkspace, selectWorkspace, workspaceLabel } from '../project/workspaces';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { linkTo, openProject, saveAsNew } from './saving';
import { change, say, useDoc, useStudio } from './store';

const problem = (e: unknown, or: string) => (e instanceof Error ? e.message : or);

export function Projects({ onClose, replace, onNew }: { onClose: () => void; replace: (what: () => unknown) => void; onNew: () => void }) {
  const doc = useDoc(), saved = useStudio((s) => s.saved);
  const [ws, setWs] = useState(() => myWorkspace()), [spaces, setSpaces] = useState(() => listWorkspaces());
  const [list, setList] = useState<Listed[] | null>(null), [error, setError] = useState(''), [sure, setSure] = useState(''), [busy, setBusy] = useState(false), [code, setCode] = useState(''), [codeError, setCodeError] = useState(false);
  const look = useCallback(async () => { setError(''); try { setList(await listSaved(ws)); } catch (e) { setList([]); setError(problem(e, 'The list could not be loaded.')); } }, [ws]);
  useEffect(() => { setList(null); void look(); }, [look]);
  const go = (c: string) => { setSpaces(selectWorkspace(c)); setWs(c); setSure(''); };
  const nick = spaces.find((w) => w.code === ws)?.nick ?? '';
  const copy = async () => { const link = location.origin + linkTo({ ws }); try { await navigator.clipboard.writeText(link); say('Workspace link copied.'); } catch { say(`Copy this link: ${link}`); } };
  return (
    <Dialog title="Projects" onClose={onClose}>
      <div className="group this">
        <label className="wide-field">Name<input value={doc.name} maxLength={80} onChange={(e) => change((d) => ({ ...d, name: e.target.value }), 'name')} /></label>
        <div className="buttons">
          <button className={saved ? '' : 'primary'} disabled={busy} onClick={async () => { setBusy(true); await saveAsNew(saved ? `${doc.name} copy`.slice(0, 80) : doc.name); setBusy(false); await look(); }}>{busy ? 'Saving…' : saved ? 'Save a copy' : 'Save to workspace'}</button>
          <button onClick={onNew}>New project</button>
        </div>
        <p className="hint">{saved ? `Changes are saved to workspace ${saved.ws} as you work.` : 'Kept in this browser only until you save it to a workspace.'}</p>
      </div>
      <h3>In this workspace</h3>
      {error ? <p className="error" role="alert">{error} <button onClick={() => void look()}>Try again</button></p> : !list ? <p className="hint">Loading…</p> : !list.length ? <p className="hint">Nothing saved yet.</p> : (
        <ul className="saved">{list.map((p) => {
          const here = saved?.id === p.id && saved.ws === ws;
          return (
            <li key={p.id}>
              <button className="plain open" disabled={here} onClick={() => replace(async () => { try { await openProject(ws, p.id); onClose(); } catch (e) { say(problem(e, 'The project could not be opened.'), 'error'); } })}><b>{p.name}</b><small>{here ? 'Open now' : new Date(p.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</small></button>
              {sure === p.id
                ? <span className="buttons"><button className="danger" onClick={async () => { try { await deleteSaved(ws, p.id); if (here) useStudio.setState({ saved: null, saveState: 'browser' }); } catch (e) { say(problem(e, 'The project could not be deleted.'), 'error'); } setSure(''); await look(); }}>Delete for good</button><button onClick={() => setSure('')}>Keep</button></span>
                : <button className="plain" aria-label={`Delete ${p.name}`} onClick={() => setSure(p.id)}><Icon name="trash" size={16} /></button>}
            </li>);
        })}</ul>)}
      <div className="group"><h3>Workspace</h3>
        <p className="hint">A workspace is a private code instead of an account. Anyone with the code can open and change what is in it, so keep the link somewhere safe.</p>
        <div className="buttons"><select aria-label="Workspace" value={ws} onChange={(e) => go(e.target.value)}>{spaces.map((w) => <option key={w.code} value={w.code}>{workspaceLabel(w)}</option>)}</select><button onClick={() => void copy()}>Copy link</button><button onClick={() => go(newCode())}>New workspace</button></div>
        <label className="wide-field">Nickname, in this browser<input key={ws} defaultValue={nick} maxLength={40} onBlur={(e) => setSpaces(nameWorkspace(ws, e.target.value))} /></label>
        <form className="buttons" onSubmit={(e) => { e.preventDefault(); const c = cleanCode(code); setCodeError(!c); if (c) { go(c); setCode(''); } }}><input aria-label="Open a workspace by its code" placeholder="Code from another device" value={code} onChange={(e) => { setCode(e.target.value); setCodeError(false); }} /><button disabled={!code.trim()}>Open code</button></form>
        {codeError && <p className="error" role="alert">That is not a workspace code. Check it against the link.</p>}
      </div>
    </Dialog>
  );
}
