import { describe, expect, it } from "vitest";
import { CoalescedRunner, shouldPollThisTick } from "../src/mac/coalesce.js";

function deferred(): { promise: Promise<void>; resolve: () => void } {
	let resolve!: () => void;
	const promise = new Promise<void>((r) => (resolve = r));
	return { promise, resolve };
}

/** For jobs that must not fail. */
const unexpected = (err: unknown): never => {
	throw err;
};

describe("CoalescedRunner", () => {
	it("runs the job once for a lone request", async () => {
		let runs = 0;
		const r = new CoalescedRunner(async () => {
			runs++;
		}, unexpected);
		await r.request();
		expect(runs).toBe(1);
	});

	it("a request during a run queues EXACTLY ONE rerun (never dropped, never stacked)", async () => {
		let runs = 0;
		const gates: Array<ReturnType<typeof deferred>> = [deferred(), deferred()];
		const r = new CoalescedRunner(async () => {
			const gate = gates[runs];
			runs++;
			if (gate) await gate.promise;
		}, unexpected);
		const first = r.request();
		// Three explicit requests while run 1 is in flight — the old guard
		// dropped all of them; here they coalesce into one rerun.
		void r.request();
		void r.request();
		void r.request();
		expect(runs).toBe(1);
		gates[0].resolve();
		gates[1].resolve();
		await first;
		await new Promise((res) => setTimeout(res, 0));
		expect(runs).toBe(2);
	});

	it("the queued rerun reads post-change state (runs AFTER the change)", async () => {
		const seen: string[] = [];
		let state = "old";
		const gate = deferred();
		let first = true;
		const r = new CoalescedRunner(async () => {
			if (first) {
				first = false;
				await gate.promise; // in-flight tick straddles the change
			}
			seen.push(state);
		}, unexpected);
		const p = r.request();
		state = "new"; // capture happens mid-tick
		void r.request(); // the post-capture repaint request
		gate.resolve();
		await p;
		await new Promise((res) => setTimeout(res, 0));
		expect(seen).toEqual(["new", "new"]);
	});

	it("a throwing job neither wedges the runner nor kills the queued rerun", async () => {
		let runs = 0;
		const errors: unknown[] = [];
		const boom = new Error("boom");
		const r = new CoalescedRunner(
			async () => {
				runs++;
				if (runs === 1) throw boom;
			},
			(err) => errors.push(err),
		);
		await r.request();
		expect(runs).toBe(1);
		expect(errors, "a failed job must be reported, never dropped").toEqual([boom]);
		await r.request();
		expect(runs).toBe(2);
	});
});

describe("shouldPollThisTick", () => {
	it("always polls while interesting", () => {
		for (let t = 0; t < 8; t++) expect(shouldPollThisTick(t, true)).toBe(true);
	});
	it("polls every 4th tick when idle", () => {
		expect([0, 1, 2, 3, 4, 5, 6, 7].map((t) => shouldPollThisTick(t, false))).toEqual([
			true, false, false, false, true, false, false, false,
		]);
	});
});
