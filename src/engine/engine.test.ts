import { describe, expect, it } from "vitest";
import { SAMPLE_SEED } from "./categories";
import { runSimulation } from "./engine";
import type { ScenarioSeed } from "./types";

describe("runSimulation", () => {
  it("forecasts the sample seed as near even and repeats exactly", () => {
    const first = runSimulation(SAMPLE_SEED);
    const second = runSimulation(SAMPLE_SEED);

    expect(first.forecast.band.key).toBe("contested");
    expect(first.forecast.band.word).toBe("The model estimates a near-even probability of adoption.");
    expect(first.forecast.band.word).not.toMatch(/middle decides/i);
    expect(first.forecast.probability).toBe(37);
    expect(first.veto).toBeNull();
    expect(first.rounds).toHaveLength(4);
    expect(first.rounds.map((round) => round.name)).toEqual([
      "OPENING POSITIONS",
      "EXAMINATION OF THE RECORD",
      "CONDITIONS AND LIMITS",
      "CLOSING POSITIONS",
    ]);
    expect(first.forecast).toEqual(second.forecast);
    expect(first.recordMarkdown).toBe(second.recordMarkdown);
    expect(first.seedHash).toBe(second.seedHash);
  });

  it("writes every seat into the common record and has the arbiter relay it", () => {
    const run = runSimulation(SAMPLE_SEED);

    for (const round of run.rounds) {
      const seats = round.messages.filter((message) => message.kind === "chat");
      expect(seats).toHaveLength(12);
      for (const seat of seats) {
        expect(run.recordMarkdown).toContain(seat.text);
      }
    }

    expect(run.recordMarkdown).toContain("# Deliberation record");
    expect(run.recordMarkdown).toContain("## Arbiter report");
    expect(run.arbiterReport).toContain("The arbiter relays the completed record. No further judgment is added.");
    expect(run.arbiterReport).toContain("Estimated probability of adoption: 37 percent.");
    expect(run.arbiterReport).not.toMatch(/middle decides|dug in|lean in/i);
    expect(run.forecast.summary).toContain("Model estimate: 37 percent");
    expect(run.forecast.band.range).toEqual([33, 47]);
    expect(run.arbiterReport).toContain("NEAR EVEN (33–47 percent)");
  });

  it("blocks intensification that skips a member vote at high financial scale", () => {
    const seed: ScenarioSeed = {
      text: "Partner with a developer to build a 6-storey rental addition on our parking lot, with proceeds funding deep energy retrofits.",
      categoryId: "intensification",
      sliders: { financial: 65, member: 55, regulatory: 45, timeline: 50 },
    };
    const run = runSimulation(seed);

    expect(run.veto).not.toBeNull();
    expect(run.forecast.band.key).toBe("blocked");
    expect(run.forecast.probability).toBeLessThanOrEqual(20);
  });
});
