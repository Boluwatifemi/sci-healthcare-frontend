import en from '@/messages/glossary/en.json';
import fr from '@/messages/glossary/fr.json';
import ha from '@/messages/glossary/ha.json';
import sw from '@/messages/glossary/sw.json';
import yo from '@/messages/glossary/yo.json';

import type { Messages } from '@/i18n/config';

/** Text only the glossary UI needs; see "Feature catalogues" in docs/i18n.md. */
export const glossaryMessages: Messages = { en, fr, sw, yo, ha };
