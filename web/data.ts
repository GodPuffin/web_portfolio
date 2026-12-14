// Projects and the intro follow the live site's wording, newest to oldest with
// Family Plan Manager last as on the live site. Experience keeps the earlier wording.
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
    { title: 'AI/Software Engineer', date: 'June 2024 – August 2026', description: [
      "Led development of an AI-agent system for funding program discovery, listing, and change tracking, giving Fundica's data team a more efficient workflow for maintaining an accurate and up-to-date database of funding opportunities.",
      'Contributed to an automated funding application platform that enables clients to apply across a wide range of programs through online forms, application portals, contact emails, and other submission workflows.',
      "Developed and maintained full-stack features across Fundica's core Advisor Pro and White Label products, contributing to both new functionality and ongoing improvements to production systems.",
    ], skills: ['PHP', 'SQL', 'JavaScript', 'TypeScript', 'Python', 'AI', 'Machine Learning', 'Web Scraping'] },
  ] },
  { company: 'Lac Marois Country Club', positions: [
    { title: 'Director', date: 'July 2025 – August 2025', description: [
      'Led a team of 20+ staff.',
      'Responsible for planning and running all camp activities, ensuring safety of campers, and providing a fun and engaging experience.',
    ], skills: ['Leadership', 'Teaching', 'Project Management'] },
  ] },
  { company: '296 - The Northern Knights', positions: [
    { title: 'Mentor', date: '2022 – Present', description: ['Serving as technical mentor to help FIRST robotics team with everything from software design to on-field coaching.'], skills: ['Java', 'Robotics', 'Teaching', 'Computer Vision', 'CAD', 'Electronics'] },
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
