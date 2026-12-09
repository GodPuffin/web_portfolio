import { useRef, useState } from 'react';
import type { MouseEvent, SyntheticEvent } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { projects, techColor } from './data';

type Project = (typeof projects)[number];
const openEasing = 'cubic-bezier(.22, 1, .36, 1)';
const closeEasing = 'cubic-bezier(.4, 0, .2, 1)';

// A <details> row whose height eases open and shut. The description, tags and
// links then arrive in a short stagger. Clicking again mid-animation reverses
// from the current height. With reduced motion the native toggle is left alone.
export function ProjectRow({ project }: { project: Project }) {
  const details = useRef<HTMLDetailsElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const animations = useRef<Animation[]>([]);
  const busy = useRef(false);
  const [expanded, setExpanded] = useState(false);

  function toggle(event: MouseEvent<HTMLElement>) {
    const element = details.current; const inner = content.current; const summary = event.currentTarget;
    if (!element || !inner || typeof element.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    event.preventDefault();
    const opening = !expanded;
    const borders = element.offsetHeight - element.clientHeight;
    const closedHeight = summary.getBoundingClientRect().height + borders;
    const from = element.getBoundingClientRect().height;
    const interrupted = Math.abs(from - closedHeight) > 1 && opening;
    animations.current.forEach(animation => animation.cancel()); animations.current = [];
    element.open = true; busy.current = true; element.dataset.animating = '';
    const to = opening ? element.getBoundingClientRect().height : closedHeight;
    setExpanded(opening);

    const height = element.animate({ height: [`${from}px`, `${to}px`] }, { duration: opening ? 440 : 320, easing: opening ? openEasing : closeEasing, fill: 'forwards' });
    const started = [height];
    if (opening) {
      // Reopening a row that is still closing only restores its opacity, so nothing flashes.
      if (interrupted) started.push(inner.animate({ opacity: [.4, 1] }, { duration: 200, easing: 'ease-out' }));
      else {
        const parts = [...inner.querySelectorAll<HTMLElement>(':scope > p, .tech-tag, .project-links a')];
        parts.forEach((part, index) => started.push(part.animate([
          { opacity: 0, transform: part.classList.contains('tech-tag') ? 'translateY(6px) scale(.9)' : 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ], { duration: 380, delay: 70 + index * 32, easing: openEasing, fill: 'backwards' })));
      }
    } else started.push(inner.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px)' }], { duration: 170, easing: 'ease-in', fill: 'forwards' }));
    animations.current = started;
    height.onfinish = () => {
      if (!opening) { element.open = false; started.forEach(animation => animation.cancel()); }
      else height.cancel();
      busy.current = false; delete element.dataset.animating;
    };
  }

  // Keeps state in step when the browser opens the row itself, as find-in-page does.
  function synced(event: SyntheticEvent<HTMLDetailsElement>) { if (!busy.current) setExpanded(event.currentTarget.open); }

  return <details className="project-row" ref={details} data-expanded={expanded || undefined} onToggle={synced}>
    <summary onClick={toggle}><span className="project-title">{project.title}</span><span className="project-type">{project.type}</span><Plus size={15} aria-hidden="true" /></summary>
    <div className="project-details" ref={content}>
      <p>{project.description}</p>
      <div className="technologies">{project.tech.map(tech => <span className={`tech-tag accent-${techColor(tech)}`} key={tech}>{tech}</span>)}</div>
      {project.links.length > 0 && <div className="project-links">{project.links.map(link => <a key={link.href} href={link.href} target="_blank" rel="noreferrer">{link.label}<ArrowUpRight size={14} /></a>)}</div>}
    </div>
  </details>;
}
