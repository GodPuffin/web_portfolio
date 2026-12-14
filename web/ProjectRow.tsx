import { ArrowUpRight, Plus } from 'lucide-react';
import { projects, techColor } from './data';
import { ExpandableRow } from './ExpandableRow';

type Project = (typeof projects)[number];

export function ProjectRow({ project }: { project: Project }) {
  return <ExpandableRow className="project-row" summary={<><span className="project-title">{project.title}</span><span className="project-type">{project.type}</span><Plus size={15} aria-hidden="true" /></>}>
    <p>{project.description}</p>
    <div className="technologies">{project.tech.map(tech => <span className={`tech-tag accent-${techColor(tech)}`} key={tech}>{tech}</span>)}</div>
    {project.links.length > 0 && <div className="project-links">{project.links.map(link => <a key={link.href} href={link.href} target="_blank" rel="noreferrer">{link.label}<ArrowUpRight size={14} /></a>)}</div>}
  </ExpandableRow>;
}
