import { ArrowUpRight, Plus } from 'lucide-react';
import { projects, techColor } from './data';
import { ExpandableRow } from './ExpandableRow';
import { term, useLang } from './i18n';

type Project = (typeof projects)[number];

export function ProjectRow({ project }: { project: Project }) {
  const lang = useLang();
  return <ExpandableRow className="project-row" summary={<><span className="project-title">{project.title}</span><span className="project-type">{project.type[lang]}</span><Plus size={15} aria-hidden="true" /></>}>
    <p>{project.description[lang]}</p>
    <div className="technologies">{project.tech.map(tech => <span className={`tech-tag accent-${techColor(tech)}`} key={tech}>{term(tech, lang)}</span>)}</div>
    {project.links.length > 0 && <div className="project-links">{project.links.map(link => <a key={link.href} href={link.href} target="_blank" rel="noreferrer">{term(link.label, lang)}<ArrowUpRight size={14} /></a>)}</div>}
  </ExpandableRow>;
}
