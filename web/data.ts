// Projects run newest to oldest; FPV Drones is the oldest.
export const projects = [
  { title: 'Argus', type: 'AI × computer vision', description: "AI-powered surveillance system for monitoring live feeds from various sources autonomously.", tech: ["TypeScript", "AI", "Computer Vision", "Web Development"], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/Argus' }, { label: 'Devpost', href: 'https://devpost.com/software/argus-w6i0pv' }], color: '#a5e4d5', icon: 'eye' },
  { title: 'Family Plan Manager', type: 'Web development', description: "A basic web application for managing shared family plans and subscriptions with friends.", tech: ["Go", "HTMX", "SQLite"], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/FamilyPlan' }, { label: 'Website', href: 'https://familyplanmanager.xyz' }], color: '#e1b9dd', icon: 'users' },
  { title: 'Made by Kate', type: 'Web development', description: "Built a complete ecommerce website for a friend's hobby business using Next.js and Stripe.", tech: ["TypeScript", "SQL", "Web Development"], links: [{ label: 'Website', href: 'https://madebykate.ca' }, { label: 'GitHub', href: 'https://github.com/GodPuffin/made-by-kate' }], color: '#fad88c', icon: 'shop' },
  { title: 'Txt2Cad', type: 'AI × design', description: "Create 3D models through a conversation with an AI capable of progressively refining your design.", tech: ["Python", "TypeScript", "AI", "CAD"], links: [{ label: 'Devpost', href: 'https://devpost.com/software/txt2cad' }], color: '#c5b5fb', icon: 'box' },
  { title: 'Pharmahacks 2024', type: 'Machine learning', description: "Developed a neural decoding model to predict mouse positions from brain activity data, using advanced data processing techniques.", tech: ["Jupyter", "Machine Learning", "Data Science"], links: [{ label: 'GitHub', href: 'https://github.com/GodPuffin/Pharmahacks2024' }], color: '#a9cafa', icon: 'brain' },
  { title: 'Northern Knights 2024', type: 'Robotics', description: "296's 2024 robot, Bilbo. Featuring a Swerve Drivetrain, Vision Processing, and effective autonomous navigation.", tech: ["Java", "Robotics", "CAD", "Computer Vision"], links: [{ label: 'GitHub', href: 'https://github.com/FRC296/FRC-2024' }], color: '#ffb8a0', icon: 'bot' },
  { title: 'FPV Drones', type: 'Hardware × flight', description: "Built and flew custom FPV drones as a hobby. Designed, 3D printed, assembled, and CNC cut custom parts for the drones.", tech: ["Robotics", "3D Printing", "Electronics", "Firmware"], links: [], color: '#cedcaa', icon: 'drone' },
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
export function techColor(tech: string) {
  const colors: Record<string, string> = { python: 'blue', jupyter: 'blue', typescript: 'cyan', javascript: 'cyan', java: 'green', leadership: 'grape', ai: 'grape', 'machine learning': 'grape', robotics: 'red', engineering: 'red', cad: 'indigo', '3d printing': 'indigo', php: 'indigo', 'computer vision': 'teal', 'data science': 'teal', 'data analysis': 'teal', 'web scraping': 'pink', 'web development': 'pink', htmx: 'pink', electronics: 'yellow', firmware: 'yellow', sql: 'orange', postgres: 'orange', sqlite: 'orange', 'project management': 'orange', go: 'violet', teaching: 'lime' };
  return colors[tech.toLowerCase()] ?? 'gray';
}
