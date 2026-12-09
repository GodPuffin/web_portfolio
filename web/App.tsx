import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowUpRight, Download, Mail, MoonStar, Plus, Sun } from 'lucide-react';
import { Github, Instagram, Linkedin } from './BrandIcons';
import { projects, experience, techColor } from './data';
const Factory = lazy(() => import('./Factory'));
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
          <p>I’m a <span className="accent-grape">Computer Engineering</span> student at the <span className="accent-blue">University of British Columbia</span>, with a background in <span className="accent-green">Computer Science</span> and <span className="accent-orange">Math</span>.</p>
          <p>I’m skilled at creating <span className="accent-indigo">innovative solutions</span> across <span className="accent-red">mechanical</span>, <span className="accent-violet">electrical</span>, and <span className="accent-cyan">software engineering</span>, with a recent focus on developing <span className="accent-pink">AI tools</span> for everyday use.</p>
          <p>When I’m not coding, you can find me <span className="accent-teal">skiing</span>, <span className="accent-indigo">sailing</span>, or <span className="accent-brown">rock climbing</span>.</p>
        </div>
        <div className="factory-stage">
          <Suspense fallback={<div className="scene-state" role="status">Loading the factory…</div>}><Factory theme={theme} /></Suspense>
        </div>
      </section>
      <div className="portfolio-sections">
        <section id="projects" aria-labelledby="projects-title">
          <h2 id="projects-title"><span aria-hidden="true">🚀</span> Projects</h2>
          <div className="project-list">{projects.map(project => <details className="project-row" key={project.title}>
            <summary><span className="project-title">{project.title}</span><span className="project-type">{project.type}</span><Plus size={15} aria-hidden="true" /></summary>
            <div className="project-details"><p>{project.description}</p><div className="technologies">{project.tech.map(tech => <span className={`tech-tag accent-${techColor(tech)}`} key={tech}>{tech}</span>)}</div>{project.links.length > 0 && <div className="project-links">{project.links.map(link => <a key={link.href} href={link.href} target="_blank" rel="noreferrer">{link.label}<ArrowUpRight size={14} /></a>)}</div>}</div>
          </details>)}</div>
        </section>
        <div className="background-sections">
          <section aria-labelledby="experience-title">
            <h2 id="experience-title"><span aria-hidden="true">📝</span> Experience</h2>
            <div className="experience-list">{experience.map(job => <article key={job.company}>
              <h3>{job.company}</h3>
              {job.positions.map(position => <div className="job-position" key={`${position.title}-${position.date}`}>
                <div className="row-heading"><p className="job-title">{position.title}</p><span>{position.date}</span></div>
                {position.description.map(paragraph => <p className="row-description" key={paragraph}>{paragraph}</p>)}
                <div className="technologies experience-tags">{position.skills.map(skill => <span className={`tech-tag accent-${techColor(skill)}`} key={skill}>{skill}</span>)}</div>
              </div>)}
            </article>)}</div>
          </section>
          <section aria-labelledby="education-title"><h2 id="education-title"><span aria-hidden="true">🎓</span> Education</h2><div className="education-list">
            <article><div className="row-heading"><h3>University of British Columbia</h3><span>2024–2028</span></div><p>BASc, Computer Engineering</p></article>
            <article><div className="row-heading"><h3>Vanier College</h3><span>2022–2024</span></div><p>DEC, Computer Science & Mathematics</p></article>
            <article><div className="row-heading"><h3>Loyola High School</h3><span>2017–2022</span></div><p>High School Diploma</p></article>
          </div></section>
        </div>
      </div>
    </main>
    <footer className="site-footer"><span>© {new Date().getFullYear()} Marcus Lee</span><div><a href="/resume.pdf" target="_blank" rel="noreferrer">Resume</a><a href="https://www.linkedin.com/in/marcus-m-lee/" target="_blank" rel="noreferrer">LinkedIn</a><a href="/editor">Layout editor</a></div></footer>
  </div>;
}
