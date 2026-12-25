import en from '@/messages/inbox/en.json';
import fr from '@/messages/inbox/fr.json';
import ha from '@/messages/inbox/ha.json';
import sw from '@/messages/inbox/sw.json';
import yo from '@/messages/inbox/yo.json';

import type { Messages } from '@/i18n/config';

/** Text only the inbox UI needs; see "Feature catalogues" in docs/i18n.md. */
export const inboxMessages: Messages = { en, fr, sw, yo, ha };
