/**
 * Optional language-model layer over the deterministic council engine.
 *
 * The engine remains the source of truth for positions, the influence
 * cascade, legal constraints, and the model estimate. When a model is
 * available, each seat writes an informed entry to the common record.
 * The arbiter report is always rebuilt from that record and adds no
 * judgment of its own. If a model call fails, the deterministic entry
 * stays on the record.
 */
import {
  ACTORS,
  ACTOR_INDEX,
  runSimulation,
  CATEGORY_BY_ID,
  AXIS_NAMES,
  AXIS_ORDER,
  ROUND_NAMES,
  ROUND_BRIEFS,
  ensureRecord,
  type Actor,
  type ActorId,
  type SimulationRun,
  type ScenarioSeed,
  type Vector8,
} from "@/engine";
import { extractJson, llmAvailable, llmChat, llmConfigured, llmModelInUse } from "../lib/llm";

export interface RunMeta {
  engine: "llm" | "deterministic";
  model: string | null;
  /** How many of the 4 deliberation rounds received model-written entries. */
  llmLayers: number;
}

const SEAT_ORDER: ActorId[] = ACTORS.map((a) => a.id);

function vectorDigest(v: Vector8): string {
  return AXIS_ORDER.map((ax, i) => `${ax} ${v[i] >= 0 ? "+" : ""}${v[i].toFixed(1)}`)
    .filter((_, i) => Math.abs(v[i]) > 0.05)
    .join(", ");
}

function personaCard(a: Actor): string {
  const weights = AXIS_ORDER.map(
    (ax, i) => `${ax}(${AXIS_NAMES[ax]}): ${a.weights[i] > 0 ? "+" : ""}${a.weights[i]}`,
  ).join(", ");
  return [
    `SEAT ${a.seat} — id "${a.id}" — ${a.name} (${a.orgLabel}).`,
    `Role: ${a.bio}`,
    `Preference map (−3..+3): ${weights}. Salience ${a.salience}, influence ${a.influence}.`,
    a.hardConstraints.length ? `Hard constraints: ${a.hardConstraints.join("; ")}.` : "No hard constraints.",
    `Conditions this seat has stated: support if ${a.qa.support} Limit: ${a.qa.limit}`,
  ].join("\n");
}

const COUNCIL_SYSTEM = `You write entries for a formal deliberation record of a Toronto housing co-operative decision. Twelve institutional seats examine one proposal across four rounds. Every seat writes to the same record.

For EACH of the 12 seats, write that seat's entry for this round. Each entry must:
- be 3 to 5 sentences of plain, formal prose;
- state the seat's position consistently with the stance score provided (−1 opposed, +1 in favour);
- give the claim, the basis for that claim (statute, funding rule, member interest, financial exposure, or a prior entry on the record), and any condition or limit;
- in rounds 2 to 4, respond to specific claims already on the record by naming the seat that made them;
- avoid slogans, rhetorical questions, jokes, and theatrical language;
- avoid inventing facts that are not in the proposal, the constraint findings, or the record.

Return ONLY a JSON array of exactly 12 objects: [{"actorId":"board","statement":"..."}, ...] using the exact seat ids given. No commentary outside the JSON.`;

function roundUserPrompt(
  seed: ScenarioSeed,
  run: SimulationRun,
  roundIdx: number,
): string {
  const round = run.rounds[roundIdx];
  const cat = CATEGORY_BY_ID[seed.categoryId];
  const lines: string[] = [
    `PROPOSAL: "${seed.text}"`,
    `Category: ${cat.label}. Action vector: ${vectorDigest(run.actionVector)}.`,
    run.veto
      ? `LEGAL CONSTRAINT ON THE RECORD: ${run.veto.statute} — ${run.veto.clause}. Legal Counsel's position is locked at −1.`
      : "No legal constraint is recorded.",
    "",
    "Constraint findings:",
    ...run.checklist.map((c) => `- ${c.framework}: ${c.status}. ${c.basis}`),
    "",
    `ROUND ${round.round} OF 4 — ${ROUND_NAMES[round.round - 1]}.`,
    ROUND_BRIEFS[round.round - 1],
    "Computed positions after this round (use exactly these):",
  ];
  for (const a of ACTORS) {
    const i = ACTOR_INDEX[a.id];
    const s = round.stances[i];
    const prev = roundIdx > 0 ? run.rounds[roundIdx - 1].stances[i] : 0;
    lines.push(
      `- ${a.id} (${a.shortName}): position ${s.toFixed(2)} (change ${s - prev >= 0 ? "+" : ""}${(s - prev).toFixed(2)})`,
    );
  }
  if (roundIdx > 0) {
    lines.push("", "Entries already on the record (respond to these where relevant):");
    for (let r = 0; r < roundIdx; r++) {
      lines.push(`Round ${run.rounds[r].round}:`);
      for (const m of run.rounds[r].messages) {
        if (m.kind === "chat" && m.actorId) {
          lines.push(`- ${m.actorId}: ${m.text.slice(0, 400)}`);
        } else if (m.kind === "veto") {
          lines.push(`- legal constraint: ${m.veto?.statute} — ${m.veto?.clause}`);
        }
      }
    }
  }
  lines.push("", "Write this round's entries now. JSON array of 12 statements, exact seat ids.");
  return lines.join("\n");
}

/** Run the deliberation. Model entries replace seat text; the arbiter restates the record. */
export async function runLlmSimulation(seed: ScenarioSeed): Promise<{ run: SimulationRun; meta: RunMeta }> {
  const run = runSimulation(seed);
  if (!llmConfigured() || !(await llmAvailable())) {
    return { run, meta: { engine: "deterministic", model: null, llmLayers: 0 } };
  }

  let llmLayers = 0;
  const councilSystem =
    COUNCIL_SYSTEM + "\n\nTHE TWELVE SEATS:\n" + ACTORS.map(personaCard).join("\n\n");

  for (let r = 0; r < run.rounds.length; r++) {
    try {
      const raw = await llmChat({
        system: councilSystem,
        user: roundUserPrompt(seed, run, r),
        maxTokens: 3200,
        temperature: 0.3,
      });
      const parsed = extractJson<{ actorId?: string; statement?: string }[]>(raw);
      const byId = new Map<string, string>();
      for (const item of parsed) {
        if (item.actorId && item.statement && SEAT_ORDER.includes(item.actorId as ActorId)) {
          byId.set(item.actorId, item.statement.trim());
        }
      }
      let replaced = 0;
      for (const m of run.rounds[r].messages) {
        if (m.kind === "chat" && m.actorId && byId.has(m.actorId)) {
          m.text = byId.get(m.actorId)!;
          replaced++;
        }
      }
      if (replaced >= 8) llmLayers++;
    } catch {
      // keep the deterministic entry for this round
    }
  }

  ensureRecord(run);

  return {
    run,
    meta: { engine: llmLayers > 0 ? "llm" : "deterministic", model: llmModelInUse(), llmLayers },
  };
}
