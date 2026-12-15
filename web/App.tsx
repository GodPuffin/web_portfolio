import { Fragment, useEffect, useState } from 'react';
import { Download, Mail, MoonStar, Plus, Sun } from 'lucide-react';
import { Analytics } from '@vercel/analytics/react';
import { Github, Instagram, Linkedin } from './BrandIcons';
import { education, experience, projects, techColor } from './data';
import { ExpandableRow } from './ExpandableRow';
import Factory from './Factory';
import { initialLang, intro, LangContext, languageKey, term, ui } from './i18n';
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
  const [lang, setLang] = useState(initialLang);
  useEffect(() => { document.documentElement.dataset.scheme = theme; }, [theme]);
  // Until the visitor picks a theme, follow the system's, including when it changes.
  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)');
    const follow = () => { let saved = null; try { saved = localStorage.getItem(themeKey); } catch { /* Storage can be unavailable in private browsing. */ } if (!saved) setTheme(system.matches ? 'dark' : 'light'); };
    system.addEventListener('change', follow); return () => system.removeEventListener('change', follow);
  }, []);
  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light'; setTheme(next);
    try { localStorage.setItem(themeKey, next); } catch { /* As above. */ }
  }
  useEffect(() => {
    document.documentElement.lang = lang;
    try { localStorage.setItem(languageKey, lang); } catch { /* As above. */ }
  }, [lang]);
  const t = ui[lang]; const themeLabel = theme === 'light' ? t.toDark : t.toLight;
  return <LangContext value={lang}><div className="portfolio">
    <a className="skip-link" href="#intro">{t.skip}</a>
    <header className="site-header">
      <a className="wordmark" href="#intro">Marcus Lee</a>
      <nav aria-label={t.contact}>
        <a className="social-icon accent-green" href="https://github.com/GodPuffin/" target="_blank" rel="noreferrer" aria-label="GitHub" title="GitHub"><Github size={21} /></a>
        <a className="social-icon accent-blue" href="https://www.linkedin.com/in/marcus-m-lee/" target="_blank" rel="noreferrer" aria-label="LinkedIn" title="LinkedIn"><Linkedin size={21} /></a>
        <a className="social-icon accent-pink" href="https://www.instagram.com/marcus.lee._/" target="_blank" rel="noreferrer" aria-label="Instagram" title="Instagram"><Instagram size={20} /></a>
        <a className="social-icon accent-grape" href="mailto:fromportfolio@puffin.mozmail.com" aria-label={t.email} title={t.email}><Mail size={20} /></a>
        <a className="social-icon accent-orange" href="/resume.pdf" target="_blank" rel="noreferrer" aria-label={t.resume} title={t.resume}><Download size={20} /></a>
        <button className="social-icon lang-toggle" onClick={() => setLang(l => l === 'en' ? 'fr' : 'en')} lang={t.other.lang} aria-label={t.other.label} title={t.other.label}>{t.other.code}</button>
        <button className="social-icon theme-toggle" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>{theme === 'light' ? <MoonStar size={20} /> : <Sun size={20} />}</button>
      </nav>
    </header>
    <main>
      <section className="hero" aria-label={t.hero}>
        <div className="intro" id="intro">
          <h1>{intro[lang].greeting}{'\u00a0'}<span className="wave-emoji" role="img" aria-label={t.wave}>👋</span></h1>
          {intro[lang].paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </div>
        <div className="factory-stage">
          <Factory theme={theme} />
        </div>
      </section>
      <div className="portfolio-sections">
        <section id="projects" aria-labelledby="projects-title">
          <h2 id="projects-title"><span aria-hidden="true">🚀</span> {t.projects}</h2>
          <div className="project-list">{projects.map(project => <ProjectRow project={project} key={project.title} />)}</div>
        </section>
        <div className="background-sections">
          <section aria-labelledby="experience-title">
            <h2 id="experience-title"><span aria-hidden="true">📝</span> {t.experience}</h2>
            <div className="experience-list">{experience.map(job => <ExpandableRow className="experience-row" key={job.company} summary={<>
              <h3>{job.company}</h3><Plus size={15} aria-hidden="true" />
              {job.positions.map(position => <Fragment key={position.title.en}><span className="job-title">{position.title[lang]}</span><span className="row-date">{position.date[lang]}</span></Fragment>)}
            </>}>
              {job.positions.map(position => <div className="job-position" key={position.title.en}>
                {position.description[lang].map(paragraph => <p className="row-description" key={paragraph}>{paragraph}</p>)}
                <div className="technologies experience-tags">{position.skills.map(skill => <span className={`tech-tag accent-${techColor(skill)}`} key={skill}>{term(skill, lang)}</span>)}</div>
              </div>)}
            </ExpandableRow>)}</div>
          </section>
          <section aria-labelledby="education-title"><h2 id="education-title"><span aria-hidden="true">🎓</span> {t.education}</h2><div className="education-list">{education.map(school => <article key={school.school.en}>
            <div className="row-heading"><h3>{school.school[lang]}</h3><span>{school.date}</span></div><p>{school.degree[lang]}</p>
            {school.highlights.length > 0 && <div className="technologies education-tags">{school.highlights.map(highlight => <span className="tech-tag accent-grape" key={highlight.en}>{highlight[lang]}</span>)}</div>}
          </article>)}</div></section>
        </div>
      </div>
    </main>
    <footer className="site-footer"><span>{t.madeIn}</span><span>{t.updated} <time dateTime={__BUILD_TIME__}>{updated}</time></span></footer>
    <Analytics />
  </div></LangContext>;
}
