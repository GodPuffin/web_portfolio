import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

export type Lang = 'en' | 'fr';
export type Localized = Record<Lang, string>;

// English is the default. A visitor's choice is remembered, like the theme.
export const languageKey = 'portfolio-language';
export function initialLang(): Lang {
  try { return localStorage.getItem(languageKey) === 'fr' ? 'fr' : 'en'; } catch { return 'en'; }
}
export const LangContext = createContext<Lang>('en');
export const useLang = () => useContext(LangContext);

export const ui = {
  en: {
    skip: 'Skip to portfolio', contact: 'Contact links', email: 'Email', resume: 'Resume',
    toDark: 'Switch to dark mode', toLight: 'Switch to light mode',
    // The language button names the other language, in that language.
    other: { lang: 'fr', code: 'FR', label: 'Lire en français' },
    hero: 'About Marcus and his factory', wave: 'waving hand',
    projects: 'Projects', experience: 'Experience', education: 'Education',
    madeIn: 'Made in Montreal.', updated: 'Updated on',
    loading: 'Loading the factory…', failed: 'The factory couldn’t start.', failedHint: 'Try a browser with WebGL enabled.',
    scene: 'Animated factory: aliens are boxed, sorted, and carried through two production lines.',
  },
  fr: {
    skip: 'Aller au portfolio', contact: 'Liens de contact', email: 'Courriel', resume: 'CV (en anglais)',
    toDark: 'Passer au mode sombre', toLight: 'Passer au mode clair',
    other: { lang: 'en', code: 'EN', label: 'Read in English' },
    hero: 'À propos de Marcus et de son usine', wave: 'main qui salue',
    projects: 'Projets', experience: 'Expérience', education: 'Formation',
    madeIn: 'Fait à Montréal.', updated: 'Mis à jour le',
    loading: 'Chargement de l’usine…', failed: 'L’usine n’a pas pu démarrer.', failedHint: 'Essayez un navigateur où WebGL est activé.',
    scene: 'Usine animée\u00a0: des extraterrestres sont mis en boîte, triés et transportés sur deux chaînes de production.',
  },
} satisfies Record<Lang, unknown>;

// French for the tags and link labels that change; names like Python stay as they are.
const glossary: Record<string, string> = {
  AI: 'IA', 'Machine Learning': 'Apprentissage automatique', 'Computer Vision': 'Vision par ordinateur', 'World Models': 'Modèles du monde',
  'Data Science': 'Science des données', 'Web Development': 'Développement web', 'Web Scraping': 'Extraction web', Robotics: 'Robotique',
  CAD: 'CAO', '3D Printing': 'Impression 3D', Electronics: 'Électronique', Firmware: 'Micrologiciel', Teaching: 'Enseignement',
  'Project Management': 'Gestion de projet', Website: 'Site web',
};
export const term = (text: string, lang: Lang) => lang === 'fr' ? glossary[text] ?? text : text;

const link = (href: string, accent: string, text: string) => <a className={`accent-${accent}`} href={href} target="_blank" rel="noreferrer">{text}</a>;
const ubc = 'https://www.ubc.ca/'; const epfl = 'https://www.epfl.ch/';

export const intro: Record<Lang, { greeting: string; paragraphs: ReactNode[] }> = {
  en: { greeting: 'Hello, I’m Marcus', paragraphs: [
    <>I’m a <span className="accent-grape">Computer Engineering</span> student at the {link(ubc, 'blue', 'University of British Columbia')}, with a background in <span className="accent-green">Computer Science</span> and <span className="accent-orange">Math</span>, heading to {link(epfl, 'red', 'EPFL')} on exchange in Spring 2027.</>,
    <>I build across <span className="accent-indigo">mechanical</span>, <span className="accent-violet">electrical</span>, and <span className="accent-cyan">software</span> systems, and lately I’ve been focused on <span className="accent-pink">robot learning</span>.</>,
    <>When I’m not coding, you can find me outdoors <span className="accent-teal">skiing</span> or <span className="accent-brown">rock climbing</span>.</>,
  ] },
  fr: { greeting: 'Bonjour, je suis Marcus', paragraphs: [
    <>Je suis étudiant en <span className="accent-grape">génie informatique</span> à l’{link(ubc, 'blue', 'Université de la Colombie-Britannique')}, avec une formation en <span className="accent-green">informatique</span> et en <span className="accent-orange">mathématiques</span>, et je pars en échange à l’{link(epfl, 'red', 'EPFL')} au printemps 2027.</>,
    <>Je travaille sur des systèmes <span className="accent-indigo">mécaniques</span>, <span className="accent-violet">électriques</span> et <span className="accent-cyan">logiciels</span>, et ces temps-ci, je me concentre sur l’<span className="accent-pink">apprentissage robotique</span>.</>,
    <>Quand je ne code pas, on me trouve dehors à faire du <span className="accent-teal">ski</span> ou de l’<span className="accent-brown">escalade</span>.</>,
  ] },
};
