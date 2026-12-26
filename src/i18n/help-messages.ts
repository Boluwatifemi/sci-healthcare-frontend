import en from '@/messages/help/en.json';
import fr from '@/messages/help/fr.json';
import ha from '@/messages/help/ha.json';
import sw from '@/messages/help/sw.json';
import yo from '@/messages/help/yo.json';

import type { Messages } from '@/i18n/config';

/** Text only the help UI needs; see "Feature catalogues" in docs/i18n.md. */
export const helpMessages: Messages = { en, fr, sw, yo, ha };
