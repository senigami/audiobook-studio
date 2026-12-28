/**
 * The public build is itself the scene bundle, served from any folder. The query
 * keeps the figure's address apart from the page's own: a browser refuses a
 * frame whose address matches two of the pages around it.
 */
export const sceneBase = './?scene-figure';
