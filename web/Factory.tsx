import { useEffect, useRef, useState } from 'react';
import { Box } from 'lucide-react';
import type { FactoryAPI, FactoryOptions } from './factory-engine';
import { FactoryLoader } from './FactoryLoader';
import { ui, useLang } from './i18n';

export default function Factory({ theme }: { theme: 'light' | 'dark' }) {
  const t = ui[useLang()];
  const host = useRef<HTMLDivElement>(null);
  const loader = useRef<HTMLDivElement>(null);
  const api = useRef<FactoryAPI | null>(null);
  const optionsRef = useRef<FactoryOptions>({ paused: false, speed: 1, theme });
  optionsRef.current = { paused: false, speed: 1, theme };
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  // The loader stays mounted while it fades out over the arriving factory.
  const [loaderMounted, setLoaderMounted] = useState(true);
  useEffect(() => {
    let cancelled = false;
    // Progress is written straight to the loader so it can update every frame without re-rendering.
    const progress = (fraction: number) => {
      const element = loader.current; if (!element) return;
      element.style.setProperty('--progress', fraction.toFixed(3));
      element.querySelector('[role=progressbar]')?.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
    };
    // The models start downloading alongside the engine instead of after it.
    import('./factory-assets').then(({ downloadFactoryModels }) => downloadFactoryModels()).catch(() => { /* The engine reports it. */ });
    import('./factory-engine').then(({ createFactory }) => createFactory(host.current!, () => optionsRef.current, progress)).then(result => {
      if (cancelled) { result.dispose(); return; }
      api.current = result;
      setStatus('ready');
    }).catch(error => { console.error('Factory could not start:', error); if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; api.current?.dispose(); api.current = null; };
  }, []);
  // The engine labels its canvas in English; keep the label in the page's language.
  useEffect(() => { host.current?.querySelector('canvas')?.setAttribute('aria-label', t.scene); }, [t, status]);
  useEffect(() => {
    if (status !== 'ready') return;
    // The canvas starts fading in with this commit; begin the assembly with it.
    api.current?.play();
    const timer = window.setTimeout(() => setLoaderMounted(false), 700);
    return () => window.clearTimeout(timer);
  }, [status]);
  return <div className="factory-host" data-status={status} ref={host}>
    {status === 'error'
      ? <div className="scene-state" role="status"><Box size={28} /><span>{t.failed}</span><small>{t.failedHint}</small></div>
      : loaderMounted && <FactoryLoader ref={loader} leaving={status === 'ready'} />}
  </div>;
}
