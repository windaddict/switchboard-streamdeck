/**
 * WHAT IT'S FOR: decides what to log when an async handler or poll fails and
 * nothing in the action caught it, so one failed request is a log line instead
 * of a step towards the plugin process exiting.
 *
 * Why it is needed: the SDK registers its `uncaughtException` handler with
 * `process.once`, so the FIRST unhandled rejection is logged and the SECOND one
 * ends the process. Since SDK 3, `getSettings()` rejects after 15 s when Stream
 * Deck never answers (1.4.1 waited forever), and it is called from poll timers
 * and key handlers that do not catch. `plugin.ts` routes every unhandled
 * rejection here. Polls that run in a `CoalescedRunner`, which catches, report
 * their failures here by name instead.
 *
 * It never logs an Error's message, or a rejected value it does not recognise:
 * Paste Snippet's errors can carry the text being pasted. It logs the error's
 * class and where it was thrown.
 */

const KNOWN_ERROR_NAMES: ReadonlySet<string> = new Set([
	"Error",
	"TypeError",
	"RangeError",
	"SyntaxError",
	"ReferenceError",
	"EvalError",
	"URIError",
	"AggregateError",
	"DOMException",
]);

/**
 * The constructor name, and NOTHING else. Not `error.name`: that property is
 * writable, and `e.name = "leaked:" + e.message` demonstrably round-trips the
 * message through it — which is exactly the leak this exists to prevent. Not
 * the message, not the stack. A throw from anywhere that touched the
 * selection/snippet text can carry that text, and Paste Snippet's contract is
 * that such text never reaches a log line at any level.
 */
export function errorClass(error: unknown): string {
	if (error === null || error === undefined) return typeof error;
	// An EXACT allowlist of the built-in error types, not a shape check: a
	// class name is normally a safe identifier, but a dynamically named
	// constructor can be built from arbitrary text — and a name-shaped secret
	// would pass any pattern. Anything else logs as the useless-but-safe
	// "Error", which is the whole point of this function.
	const ctor = (error as { constructor?: { name?: unknown } }).constructor;
	const name = typeof ctor?.name === "string" ? ctor.name : "";
	return KNOWN_ERROR_NAMES.has(name) ? name : error instanceof Error ? "Error" : typeof error;
}

/** The string SDK 3 rejects with when Stream Deck does not answer a request. */
const SDK_TIMEOUT = "The request timed out";

/** How long an identical line stays quiet, so a failing poll cannot fill the log. */
export const REPEAT_QUIET_MS = 60_000;

/**
 * One log line for a rejected value, with no text taken from an error message or
 * from a class name outside the built-in ones. `what` names the work that failed.
 */
export function describeRejection(reason: unknown, what = "Unhandled rejection"): string {
	if (reason === SDK_TIMEOUT) return `${what}: Stream Deck did not answer a request (SDK timeout).`;
	if (!(reason instanceof Error)) return `${what}: a ${typeof reason} value, details omitted.`;
	// The stack repeats the message, which may span lines and may itself contain
	// text shaped like a frame, so cut the message out by value before looking.
	// If it cannot be located, report no frame rather than risk printing it.
	const stack = reason.stack ?? "";
	const at = stack.indexOf(reason.message);
	const frames = at === -1 ? "" : stack.slice(at + reason.message.length);
	const frame = /^\s+at (.+)$/m.exec(frames)?.[1];
	return `${what}: ${errorClass(reason)}${frame ? ` at ${frame}` : ""}, message omitted.`;
}

/**
 * Returns a handler that logs each rejection, holding back a line identical to
 * one logged within {@link REPEAT_QUIET_MS}. The next one logged after that
 * says how many were held back, so the gap is visible. `now` is injectable for
 * tests.
 */
export function createRejectionReporter(
	log: (line: string) => void,
	now: () => number = () => performance.now(),
): (reason: unknown, what?: string) => void {
	const seen = new Map<string, { at: number; held: number }>();
	return (reason, what) => {
		const line = describeRejection(reason, what);
		const last = seen.get(line);
		const at = now();
		if (last !== undefined && at - last.at < REPEAT_QUIET_MS) {
			last.held++;
			return;
		}
		seen.set(line, { at, held: 0 });
		log(last !== undefined && last.held > 0 ? `${line} (${last.held} identical held back)` : line);
	};
}
