import { describe, expect, it } from "vitest";

import { createRejectionReporter, describeRejection, REPEAT_QUIET_MS } from "../src/mac/rejection-log.js";

describe("describeRejection", () => {
	it("names the SDK's settings timeout", () => {
		expect(describeRejection("The request timed out")).toContain("Stream Deck did not answer");
	});

	it("never prints an error's message, even one that spans lines or imitates a stack frame", () => {
		const err = new TypeError("hunter2\n    at hunter2 (secret.ts:1:1)\nhunter2");
		const line = describeRejection(err);
		expect(line).not.toContain("hunter2");
		expect(line).not.toContain("secret.ts");
		expect(line).toContain("TypeError");
		expect(line, "the real frame must survive").toContain("rejection-log.test.ts");
	});

	it("prints no frame when the message was changed after the stack was captured", () => {
		const err = new Error("    at hunter2 (secret.ts:1:1)");
		err.stack = "Error: old\n    at hunter2 (secret.ts:1:1)";
		err.message = "new";
		expect(describeRejection(err)).toBe("Unhandled rejection: Error, message omitted.");
	});

	it("never prints a class name built from arbitrary text", () => {
		const Named = { ["hunter2"]: class extends Error {} }.hunter2;
		const err = new Named("x");
		expect(err.constructor.name, "the fixture must carry the adversarial name").toBe("hunter2");
		err.stack = "Error: x\n    at real (file.ts:1:1)";
		expect(describeRejection(err)).toBe("Unhandled rejection: Error at real (file.ts:1:1), message omitted.");
	});

	it("names the work that failed when told", () => {
		expect(describeRejection("The request timed out", "AI Project poll failed")).toMatch(/^AI Project poll failed: /);
	});

	it("never prints an unrecognised string or object", () => {
		expect(describeRejection("hunter2")).not.toContain("hunter2");
		expect(describeRejection({ text: "hunter2" })).not.toContain("hunter2");
		expect(describeRejection(undefined)).toContain("undefined");
	});
});

describe("createRejectionReporter", () => {
	it("holds back identical lines for the quiet period, then reports how many", () => {
		const lines: string[] = [];
		let t = 0;
		const report = createRejectionReporter((l) => lines.push(l), () => t);
		report("The request timed out");
		t = REPEAT_QUIET_MS - 1;
		report("The request timed out");
		expect(lines).toHaveLength(1);
		t = REPEAT_QUIET_MS;
		report("The request timed out");
		expect(lines).toHaveLength(2);
		expect(lines[1]).toContain("1 identical held back");
	});

	it("does not hold back a different failure", () => {
		const lines: string[] = [];
		const report = createRejectionReporter((l) => lines.push(l), () => 0);
		report("The request timed out");
		report(new RangeError("x"));
		expect(lines).toHaveLength(2);
	});
});
