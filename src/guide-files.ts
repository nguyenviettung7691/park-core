/*
 * The user guide's two PDFs (#3): the app links to them, the Vite plugin ships them and the guide
 * tools write them. Node also loads this file directly, so it must not import anything.
 */
export type GuideLang = 'vi' | 'en';

export const GUIDE_FILES: Readonly<Record<GuideLang, string>> = {
  vi: 'park-core-huong-dan-su-dung.pdf',
  en: 'park-core-user-guide-en.pdf',
};

/** Where the app serves a guide. */
export const guideUrl = (lang: GuideLang): string => `/guide/${GUIDE_FILES[lang]}`;
