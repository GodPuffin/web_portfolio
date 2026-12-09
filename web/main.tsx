import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import App from './App';
import './style.css';
const LayoutEditor = lazy(() => import('./LayoutEditor'));
const editor = /^\/editor(?:\/(?:index\.html)?)?$/.test(location.pathname);
if (editor) document.title = 'Factory Workshop — Layout Editor';
createRoot(document.getElementById('root')!).render(editor ? <Suspense fallback={<div className="scene-state">Opening the workshop…</div>}><LayoutEditor /></Suspense> : <App />);
