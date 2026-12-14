import { Fragment, useEffect, useState } from 'react';
import { Download, Mail, MoonStar, Plus, Sun } from 'lucide-react';
import { Github, Instagram, Linkedin } from './BrandIcons';
import { education, experience, projects, techColor } from './data';
import { ExpandableRow } from './ExpandableRow';
import Factory from './Factory';
import { ProjectRow } from './ProjectRow';

// The build date, shown in the visitor's own timezone as YYYY-MM-DD.
const updated = new Date(__BUILD_TIME__).toLocaleDateString('en-CA');
const themeKey = 'portfolio-color-scheme';
function initialTheme(): 'light' | 'dark' {
  const scheme = document.documentElement.dataset.scheme;
  return scheme === 'dark' ? 'dark' : 'light';
}

export default function App() {
  const [theme, setTheme] = useState(initialTheme);
  useEffect(() => {
    document.documentElement.dataset.scheme = theme;
    try { localStorage.setItem(themeKey, theme); } catch { /* Storage can be unavailable in private browsing. */ }
  }, [theme]);
  return <div className="portfolio">
    <a className="skip-link" href="#intro">Skip to portfolio</a>
    <header className="site-header">
      <a className="wordmark" href="#intro">Marcus Lee</a>
      <nav aria-label="Contact links">
        <a className="social-icon accent-green" href="https://github.com/GodPuffin/" target="_blank" rel="noreferrer" aria-label="GitHub" title="GitHub"><Github size={21} /></a>
        <a className="social-icon accent-blue" href="https://www.linkedin.com/in/marcus-m-lee/" target="_blank" rel="noreferrer" aria-label="LinkedIn" title="LinkedIn"><Linkedin size={21} /></a>
        <a className="social-icon accent-pink" href="https://www.instagram.com/marcus.lee._/" target="_blank" rel="noreferrer" aria-label="Instagram" title="Instagram"><Instagram size={20} /></a>
        <a className="social-icon accent-grape" href="mailto:fromportfolio@puffin.mozmail.com" aria-label="Email" title="Email"><Mail size={20} /></a>
        <a className="social-icon accent-orange" href="/resume.pdf" target="_blank" rel="noreferrer" aria-label="Resume" title="Resume"><Download size={20} /></a>
        <button className="social-icon theme-toggle" onClick={() => setTheme(t => t === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'} title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'} aria-pressed={theme === 'dark'}>{theme === 'light' ? <MoonStar size={20} /> : <Sun size={20} />}</button>
      </nav>
    </header>
    <main>
      <section className="hero" aria-label="About Marcus and his factory">
        <div className="intro" id="intro">
          <h1>Hello, I’m Marcus <span className="wave-emoji" aria-label="waving hand">👋</span></h1>
          <p>I’m a <span className="accent-grape">Computer Engineering</span> student at the <a className="accent-blue" href="https://www.ubc.ca/" target="_blank" rel="noreferrer">University of British Columbia</a>, with a background in <span className="accent-green">Computer Science</span> and <span className="accent-orange">Math</span>, heading to <a className="accent-red" href="https://www.epfl.ch/" target="_blank" rel="noreferrer">EPFL</a> on exchange in Spring 2027.</p>
          <p>I build across <span className="accent-indigo">mechanical</span>, <span className="accent-violet">electrical</span>, and <span className="accent-cyan">software</span> systems, and lately I’ve been focused on <span className="accent-pink">robot learning</span>.</p>
          <p>When I’m not coding, you can find me outdoors <span className="accent-teal">skiing</span> or <span className="accent-brown">rock climbing</span>.</p>
        </div>
        <div className="factory-stage">
          <Factory theme={theme} />
        </div>
      </section>
      <div className="portfolio-sections">
        <section id="projects" aria-labelledby="projects-title">
          <h2 id="projects-title"><span aria-hidden="true">🚀</span> Projects</h2>
          <div className="project-list">{projects.map(project => <ProjectRow project={project} key={project.title} />)}</div>
        </section>
        <div className="background-sections">
          <section aria-labelledby="experience-title">
            <h2 id="experience-title"><span aria-hidden="true">📝</span> Experience</h2>
            <div className="experience-list">{experience.map(job => <ExpandableRow className="experience-row" key={job.company} summary={<>
              <h3>{job.company}</h3><Plus size={15} aria-hidden="true" />
              {job.positions.map(position => <Fragment key={`${position.title}-${position.date}`}><span className="job-title">{position.title}</span><span className="row-date">{position.date}</span></Fragment>)}
            </>}>
              {job.positions.map(position => <div className="job-position" key={`${position.title}-${position.date}`}>
                {position.description.map(paragraph => <p className="row-description" key={paragraph}>{paragraph}</p>)}
                <div className="technologies experience-tags">{position.skills.map(skill => <span className={`tech-tag accent-${techColor(skill)}`} key={skill}>{skill}</span>)}</div>
              </div>)}
            </ExpandableRow>)}</div>
          </section>
          <section aria-labelledby="education-title"><h2 id="education-title"><span aria-hidden="true">🎓</span> Education</h2><div className="education-list">{education.map(school => <article key={school.school}>
            <div className="row-heading"><h3>{school.school}</h3><span>{school.date}</span></div><p>{school.degree}</p>
            {school.highlights.length > 0 && <div className="technologies education-tags">{school.highlights.map(highlight => <span className="tech-tag accent-grape" key={highlight}>{highlight}</span>)}</div>}
          </article>)}</div></section>
        </div>
      </div>
    </main>
    <footer className="site-footer"><span>Made in Montreal.</span><span>Updated on <time dateTime={__BUILD_TIME__}>{updated}</time></span></footer>
  </div>;
}
