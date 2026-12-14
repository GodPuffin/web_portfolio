// Content mirrors the live site's wording. Projects run newest to oldest, with
// Family Plan Manager last as on the live site.
export const projects = [
  { title: 'Doom WM', type: 'AI × world models', description: 'An action-conditioned visual world model with graph memory for goal-image navigation in ViZDoom, with procedural mazes and evaluation tools for studying place recognition, memory, and long-horizon planning.', tech: ['Python', 'PyTorch', 'World Models', 'Computer Vision'], links: [] },
  { title: 'Argus', type: 'AI × computer vision', description: 'Live-video analysis platform with visual event detection, semantic search, and AI incident reporting. Won two sponsor prizes at Cal Hacks (UC Berkeley).', tech: ['TypeScript', 'AI', 'Computer Vision', 'Web Development'], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/Argus' }, { label: 'Devpost', href: 'https://devpost.com/software/argus-w6i0pv' }] },
  { title: 'Txt2CAD', type: 'AI × design', description: 'Conversational CAD generation: turns natural-language requests into executable CadQuery designs using multi-agent task decomposition and iterative code execution with error recovery.', tech: ['Python', 'TypeScript', 'AI', 'CAD'], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/txt2cad' }, { label: 'Devpost', href: 'https://devpost.com/software/txt2cad' }] },
  { title: 'Neural Decoding', type: 'Machine learning', description: 'PharmaHacks 2024: predicted mouse position from calcium-imaging activity in the retrosplenial cortex, aligning asynchronous imaging data and training random forest regressors.', tech: ['Python', 'Machine Learning', 'Data Science'], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/Pharmahacks2024' }] },
  { title: 'Northern Knights 2024', type: 'Robotics', description: "296's 2024 robot, Bilbo. Featuring a Swerve Drivetrain, Vision Processing, and effective autonomous navigation.", tech: ['Java', 'Robotics', 'CAD', 'Computer Vision'], links: [{ label: 'GitHub', href: 'https://github.com/FRC296/FRC-2024' }] },
  { title: 'FPV Drones', type: 'Hardware × flight', description: 'Built and flew custom FPV drones as a hobby. Designed, 3D printed, assembled, and CNC cut custom parts for the drones.', tech: ['Robotics', '3D Printing', 'Electronics', 'Firmware'], links: [] },
  { title: 'Family Plan Manager', type: 'Web development', description: 'A basic web application for managing shared family plans and subscriptions with friends.', tech: ['Go', 'HTMX', 'SQLite'], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/FamilyPlan' }, { label: 'Website', href: 'https://familyplanmanager.xyz' }] },
];
export const experience = [
  { company: 'Fundica', positions: [
    { title: 'Software / AI Developer', date: 'May 2026 – August 2026', description: ['Developed AI workflows for funding program discovery, source validation, and semantic search, building on the change-detection and data-entry tools from earlier terms.'], skills: ['Python', 'PHP', 'AI', 'Web Scraping', 'SQL'] },
    { title: 'Development Intern', date: 'June – August 2024, April – June 2025', description: ["Full stack work on Fundica's core platform. Built an internal AI data entry tool, then designed an AI-powered change-detection system that monitors funding program websites and flags meaningful changes, helping analysts keep the funding database current."], skills: ['PHP', 'SQL', 'JavaScript', 'TypeScript', 'Python', 'AI', 'Web Scraping'] },
  ] },
  { company: '296 - The Northern Knights', positions: [
    { title: 'Technical Mentor', date: '2022 – 2026', description: ['Mentored FIRST Robotics students across software, CAD, electronics, whole-robot debugging, and on-field strategy.'], skills: ['Teaching', 'Robotics', 'CAD', 'Electronics'] },
    { title: 'Team Captain & Lead Programmer', date: '2017 – 2022', description: ['Developed Java software for swerve drive, computer vision, and autonomous navigation, integrating perception, PID/feedforward control, and electromechanical systems on competition robots.'], skills: ['Java', 'Robotics', 'Computer Vision', 'Controls', 'Leadership'] },
  ] },
  { company: 'Lac Marois Country Club', positions: [
    { title: 'Camp Director', date: 'Summer 2025', description: ['Responsible for planning and running all camp activities, ensuring safety of campers, and providing a fun and engaging experience.'], skills: ['Leadership', 'Teaching', 'Project Management'] },
    { title: 'Head of Sailing', date: 'Summer 2023', description: ['Responsible for planning and running sailing events, training new sailors, and maintaining boats.'], skills: ['Leadership', 'Teaching'] },
    { title: 'Camp Instructor', date: 'Summer 2022, 2021', description: ['Teaching sailing, swimming, canoeing, and more to kids.'], skills: ['Teaching'] },
  ] },
];
export const education = [
  { school: 'University of British Columbia', degree: 'BASc, Computer Engineering', date: '2024–2028', highlights: ["Dean's List", 'EPFL exchange, Spring 2027'] },
  { school: 'Vanier College', degree: 'DEC, Computer Science & Mathematics', date: '2022–2024', highlights: ["Dean's List"] },
  { school: 'Loyola High School', degree: 'High School Diploma', date: '2017–2022', highlights: [] },
];
export function techColor(tech: string) {
  const colors: Record<string, string> = { python: 'blue', jupyter: 'blue', typescript: 'cyan', javascript: 'cyan', java: 'green', leadership: 'grape', ai: 'grape', 'machine learning': 'grape', pytorch: 'grape', 'world models': 'grape', robotics: 'red', engineering: 'red', controls: 'red', cad: 'indigo', '3d printing': 'indigo', php: 'indigo', 'computer vision': 'teal', 'data science': 'teal', 'data analysis': 'teal', 'web scraping': 'pink', 'web development': 'pink', htmx: 'pink', electronics: 'yellow', firmware: 'yellow', sql: 'orange', postgres: 'orange', sqlite: 'orange', 'project management': 'orange', go: 'violet', teaching: 'lime' };
  return colors[tech.toLowerCase()] ?? 'gray';
}
