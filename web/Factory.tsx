import { useEffect, useRef, useState } from 'react';
import { Box, LoaderCircle } from 'lucide-react';
import type { FactoryAPI, FactoryOptions } from './factory-engine';
export default function Factory({ theme }: { theme: 'light' | 'dark' }) {
  const host = useRef<HTMLDivElement>(null);
  const optionsRef = useRef<FactoryOptions>({ paused: false, speed: 1, theme });
  optionsRef.current = { paused: false, speed: 1, theme };
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    let cancelled = false;
    let api: FactoryAPI | undefined;
    import('./factory-engine').then(({ createFactory }) => createFactory(host.current!, () => optionsRef.current)).then(result => {
      if (cancelled) { result.dispose(); return; }
      api = result;
      setStatus('ready');
    }).catch(error => { console.error('Factory could not start:', error); if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; api?.dispose(); };
  }, []);
  return <div className="factory-host" data-status={status} ref={host}>
    {status !== 'ready' && <div className="scene-state" role="status">
      {status === 'loading' ? <><LoaderCircle className="spin" size={24} /><span>Loading the factory…</span></> : <><Box size={28} /><span>The factory couldn’t start.</span><small>Try a browser with WebGL enabled.</small></>}
    </div>}
  </div>;
}
