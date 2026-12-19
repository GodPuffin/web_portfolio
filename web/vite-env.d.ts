/// <reference types="vite/client" />
declare const __BUILD_TIME__: string;
declare module 'virtual:factory-models' {
  /** The packed factory models: where to fetch them, and the packed file's size in bytes. */
  const pack: { url: string; size: number };
  export default pack;
}
