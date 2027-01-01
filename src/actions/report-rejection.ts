/**
 * WHAT IT'S FOR: the one rejection reporter the whole plugin shares, writing to
 * the Stream Deck log. One instance, so the quiet period in `rejection-log.ts`
 * covers every caller. What to print is decided there, and tested there.
 */

import streamDeck from "@elgato/streamdeck";

import { createRejectionReporter } from "../mac/rejection-log.js";

export const reportRejection = createRejectionReporter((line) => streamDeck.logger.error(line));
