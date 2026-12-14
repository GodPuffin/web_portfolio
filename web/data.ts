import type { Lang, Localized } from './i18n';

// Projects and the intro follow the live site's wording, newest to oldest with
// Family Plan Manager last as on the live site. Experience keeps the earlier wording.
// Tags and link labels stay in English here; i18n.tsx translates the ones that change.
export const projects: { title: string; type: Localized; description: Localized; tech: string[]; links: { label: string; href: string }[] }[] = [
  { title: 'Doom WM', type: { en: 'AI × world models', fr: 'IA × modèles du monde' },
    description: {
      en: 'An action-conditioned visual world model with graph memory for goal-image navigation in ViZDoom, with procedural mazes and evaluation tools for studying place recognition, memory, and long-horizon planning.',
      fr: 'Un modèle du monde visuel conditionné par les actions, doté d’une mémoire en graphe, pour naviguer vers une image cible dans ViZDoom, avec des labyrinthes procéduraux et des outils d’évaluation pour étudier la reconnaissance de lieux, la mémoire et la planification à long horizon.',
    }, tech: ['Python', 'PyTorch', 'World Models', 'Computer Vision'], links: [] },
  { title: 'Argus', type: { en: 'AI × computer vision', fr: 'IA × vision par ordinateur' },
    description: {
      en: 'Live-video analysis platform with visual event detection, semantic search, and AI incident reporting. Won two sponsor prizes at Cal Hacks (UC Berkeley).',
      fr: 'Plateforme d’analyse vidéo en direct avec détection d’événements visuels, recherche sémantique et rapports d’incident générés par IA. Lauréate de deux prix de commanditaires à Cal Hacks (UC Berkeley).',
    }, tech: ['TypeScript', 'AI', 'Computer Vision', 'Web Development'], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/Argus' }, { label: 'Devpost', href: 'https://devpost.com/software/argus-w6i0pv' }] },
  { title: 'Txt2CAD', type: { en: 'AI × design', fr: 'IA × conception' },
    description: {
      en: 'Conversational CAD generation: turns natural-language requests into executable CadQuery designs using multi-agent task decomposition and iterative code execution with error recovery.',
      fr: 'Génération de CAO conversationnelle : transforme des demandes en langage naturel en conceptions CadQuery exécutables, grâce à une décomposition des tâches entre plusieurs agents et à une exécution itérative du code avec reprise sur erreur.',
    }, tech: ['Python', 'TypeScript', 'AI', 'CAD'], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/txt2cad' }, { label: 'Devpost', href: 'https://devpost.com/software/txt2cad' }] },
  { title: 'Neural Decoding', type: { en: 'Machine learning', fr: 'Apprentissage automatique' },
    description: {
      en: 'PharmaHacks 2024: predicted mouse position from calcium-imaging activity in the retrosplenial cortex, aligning asynchronous imaging data and training random forest regressors.',
      fr: 'PharmaHacks 2024 : prédiction de la position d’une souris à partir de l’activité en imagerie calcique du cortex rétrosplénial, en alignant des données d’imagerie asynchrones et en entraînant des régresseurs à forêts aléatoires.',
    }, tech: ['Python', 'Machine Learning', 'Data Science'], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/Pharmahacks2024' }] },
  { title: 'Northern Knights 2024', type: { en: 'Robotics', fr: 'Robotique' },
    description: {
      en: "296's 2024 robot, Bilbo. Featuring a Swerve Drivetrain, Vision Processing, and effective autonomous navigation.",
      fr: 'Bilbo, le robot 2024 de l’équipe 296, doté d’un châssis swerve, de traitement de la vision et d’une navigation autonome efficace.',
    }, tech: ['Java', 'Robotics', 'CAD', 'Computer Vision'], links: [{ label: 'GitHub', href: 'https://github.com/FRC296/FRC-2024' }] },
  { title: 'FPV Drones', type: { en: 'Hardware × flight', fr: 'Matériel × vol' },
    description: {
      en: 'Built and flew custom FPV drones as a hobby. Designed, 3D printed, assembled, and CNC cut custom parts for the drones.',
      fr: 'Construction et pilotage de drones FPV personnalisés, par passion. Conception, impression 3D, assemblage et découpe CNC de pièces sur mesure pour ces drones.',
    }, tech: ['Robotics', '3D Printing', 'Electronics', 'Firmware'], links: [] },
  { title: 'Family Plan Manager', type: { en: 'Web development', fr: 'Développement web' },
    description: {
      en: 'A basic web application for managing shared family plans and subscriptions with friends.',
      fr: 'Une application web simple pour gérer des forfaits familiaux et des abonnements partagés entre amis.',
    }, tech: ['Go', 'HTMX', 'SQLite'], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/FamilyPlan' }, { label: 'Website', href: 'https://familyplanmanager.xyz' }] },
];
// "Ingénieur" is a reserved title in Quebec, so the French job title says "développeur".
export const experience: { company: string; positions: { title: Localized; date: Localized; description: Record<Lang, string[]>; skills: string[] }[] }[] = [
  { company: 'Fundica', positions: [
    { title: { en: 'AI/Software Engineer', fr: 'Développeur IA et logiciel' }, date: { en: 'June 2024 – August 2026', fr: 'juin 2024 – août 2026' }, description: {
      en: [
        "Led development of an AI-agent system for funding program discovery, listing, and change tracking, giving Fundica's data team a more efficient workflow for maintaining an accurate and up-to-date database of funding opportunities.",
        'Contributed to an automated funding application platform that enables clients to apply across a wide range of programs through online forms, application portals, contact emails, and other submission workflows.',
        "Developed and maintained full-stack features across Fundica's core Advisor Pro and White Label products, contributing to both new functionality and ongoing improvements to production systems.",
      ],
      fr: [
        'Direction du développement d’un système d’agents IA pour la découverte, le référencement et le suivi des changements des programmes de financement, qui offre à l’équipe des données de Fundica un flux de travail plus efficace pour tenir à jour une base de données exacte des occasions de financement.',
        'Contribution à une plateforme de demandes de financement automatisées qui permet aux clients de postuler à un large éventail de programmes au moyen de formulaires en ligne, de portails de demande, de courriels et d’autres processus de soumission.',
        'Développement et maintenance de fonctionnalités full-stack dans les principaux produits de Fundica, Advisor Pro et White Label, tant pour de nouvelles fonctionnalités que pour l’amélioration continue des systèmes en production.',
      ],
    }, skills: ['PHP', 'SQL', 'JavaScript', 'TypeScript', 'Python', 'AI', 'Machine Learning', 'Web Scraping'] },
  ] },
  { company: 'Lac Marois Country Club', positions: [
    { title: { en: 'Director', fr: 'Directeur' }, date: { en: 'July 2025 – August 2025', fr: 'juillet 2025 – août 2025' }, description: {
      en: [
        'Led a team of 20+ staff.',
        'Responsible for planning and running all camp activities, ensuring safety of campers, and providing a fun and engaging experience.',
      ],
      fr: [
        'Direction d’une équipe de plus de 20 employés.',
        'Responsable de la planification et du déroulement de toutes les activités du camp, de la sécurité des campeurs et d’une expérience amusante et stimulante.',
      ],
    }, skills: ['Leadership', 'Teaching', 'Project Management'] },
  ] },
  { company: '296 - The Northern Knights', positions: [
    { title: { en: 'Mentor', fr: 'Mentor' }, date: { en: '2022 – Present', fr: '2022 – aujourd’hui' }, description: {
      en: ['Serving as technical mentor to help FIRST robotics team with everything from software design to on-field coaching.'],
      fr: ['Mentor technique d’une équipe de robotique FIRST, de la conception logicielle à l’encadrement sur le terrain.'],
    }, skills: ['Java', 'Robotics', 'Teaching', 'Computer Vision', 'CAD', 'Electronics'] },
  ] },
];
export const education: { school: Localized; degree: Localized; date: string; highlights: Localized[] }[] = [
  { school: { en: 'University of British Columbia', fr: 'Université de la Colombie-Britannique' }, degree: { en: 'BASc, Computer Engineering', fr: 'B. Sc. A., génie informatique' }, date: '2024–2028',
    highlights: [{ en: "Dean's List", fr: 'Palmarès du doyen' }, { en: 'EPFL exchange, Spring 2027', fr: 'Échange à l’EPFL, printemps 2027' }] },
  { school: { en: 'Vanier College', fr: 'Collège Vanier' }, degree: { en: 'DEC, Computer Science & Mathematics', fr: 'DEC, informatique et mathématiques' }, date: '2022–2024',
    highlights: [{ en: "Dean's List", fr: 'Palmarès du doyen' }] },
  { school: { en: 'Loyola High School', fr: 'Loyola High School' }, degree: { en: 'High School Diploma', fr: 'Diplôme d’études secondaires' }, date: '2017–2022', highlights: [] },
];
export function techColor(tech: string) {
  const colors: Record<string, string> = { python: 'blue', jupyter: 'blue', typescript: 'cyan', javascript: 'cyan', java: 'green', leadership: 'grape', ai: 'grape', 'machine learning': 'grape', pytorch: 'grape', 'world models': 'grape', robotics: 'red', engineering: 'red', controls: 'red', cad: 'indigo', '3d printing': 'indigo', php: 'indigo', 'computer vision': 'teal', 'data science': 'teal', 'data analysis': 'teal', 'web scraping': 'pink', 'web development': 'pink', htmx: 'pink', electronics: 'yellow', firmware: 'yellow', sql: 'orange', postgres: 'orange', sqlite: 'orange', 'project management': 'orange', go: 'violet', teaching: 'lime' };
  return colors[tech.toLowerCase()] ?? 'gray';
}
