import { Component, Suspense, lazy, useEffect, type ReactNode } from 'react';
import { TEAMS } from './data/loader';
import { applyTheme } from './lib/color';
import { getGame, useStoreVersion, exportNow } from './career/store';
import { isDark, setUi, useUi } from './components/control';
import { Button } from './components/ui';
import Start from './components/Start';
import Shell from './components/Shell';

const LiveGame = lazy(() => import('./components/LiveGame'));

class Guard extends Component<{ children: ReactNode }, { err: string }> {
  state = { err: '' }; static getDerivedStateFromError(e: Error) { return { err: e.message || 'Unknown error' }; }
  render() { return this.state.err ? <div className="max-w-md mx-auto p-6 mt-16 bg-panel border border-line rounded-xl"><h1 className="text-lg font-medium">This screen stopped working</h1><p className="mt-2 text-ink2">{this.state.err}</p><p className="mt-2 text-ink2">Your last autosave is safe. Reload to pick it back up, or export a copy first.</p><div className="flex gap-2 mt-5"><button className="h-10 px-4 rounded-lg bg-accent text-on font-medium" onClick={() => location.reload()}>Reload</button><button className="h-10 px-4 rounded-lg border border-line" onClick={exportNow}>Export career</button></div></div> : this.props.children; }
}

export default function App() {
  useStoreVersion(); const ui = useUi(); const s = getGame(); const t = s ? TEAMS[s.uid] : null; const dark = isDark();
  useEffect(() => { applyTheme(t?.color ?? '#1d4f91', t?.alt ?? '#ffffff', dark); }, [t, dark]);
  return <Guard>{s ? <Shell /> : <Start />}{s && ui.live && <Suspense fallback={<div className="fixed inset-0 z-50 bg-[#0c0d10] text-white grid place-items-center">Opening the arena</div>}><LiveGame key={ui.live === 'camp' ? 'camp' : `${ui.live.d}-${ui.live.h}`} what={ui.live} onClose={() => setUi({ live: null })} /></Suspense>}{ui.ask && <div className="fixed inset-0 z-[70] bg-black/60 grid place-items-center p-4"><div role="alertdialog" aria-modal className="rise bg-panel border border-line rounded-2xl p-5 w-full max-w-sm"><p className="font-medium">{ui.ask.text}</p><div className="flex gap-2 justify-end mt-5"><Button onClick={() => ui.ask!.done(false)}>Cancel</Button><Button kind="primary" autoFocus onClick={() => ui.ask!.done(true)}>{ui.ask.yes}</Button></div></div></div>}{ui.toast && <div role="status" className="rise fixed z-[60] left-1/2 -translate-x-1/2 bottom-24 lg:bottom-6 max-w-[92vw] bg-ink text-panel rounded-lg px-4 py-3 text-sm shadow-lg">{ui.toast}</div>}</Guard>;
}
