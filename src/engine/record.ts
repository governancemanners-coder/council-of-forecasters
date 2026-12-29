/**
 * Common deliberation record and arbiter relay.
 *
 * Every seat writes a structured entry into one Markdown document.
 * After the final round, the arbiter restates that record. The arbiter
 * does not add a slogan, a recommendation, or a judgment of its own.
 */
import { ACTORS, ACTOR_BY_ID, ACTOR_INDEX, GATEKEEPERS } from './actors';
import { CATEGORY_BY_ID } from './categories';
import { INFLUENCE_MATRIX } from './influence';
import type {
  Actor,
  ActorId,
  ChatMessage,
  ForecastResult,
  SimulationRun,
  StanceBucket,
  VetoInfo,
} from './types';
import { AXIS_NAMES, AXIS_ORDER, ROUND_BRIEFS, ROUND_NAMES } from './types';

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(2)}`;

export function positionLabel(bucket: StanceBucket): string {
  if (bucket === 'support') return 'in favour';
  if (bucket === 'oppose') return 'opposed';
  return 'undecided';
}

function dominantAxis(actor: Actor, stance: number): { name: string; def: string } {
  let best = 0;
  let bestMag = -1;
  for (let i = 0; i < 8; i++) {
    const aligned = stance >= 0 ? actor.weights[i] : -actor.weights[i];
    if (Math.abs(actor.weights[i]) > 0 && aligned > bestMag) {
      bestMag = aligned;
      best = i;
    }
  }
  const axis = AXIS_ORDER[best];
  return { name: AXIS_NAMES[axis], def: axis };
}

function strongestInfluencer(actorId: ActorId): Actor | null {
  const row = INFLUENCE_MATRIX[ACTOR_INDEX[actorId]];
  let best = -1;
  let weight = 0;
  for (let j = 0; j < row.length; j++) {
    if (row[j] > weight) {
      weight = row[j];
      best = j;
    }
  }
  return best >= 0 && weight > 0 ? ACTORS[best] : null;
}

function constraintSentence(run: Pick<SimulationRun, 'checklist' | 'veto'>, actor: Actor): string {
  if (run.veto && actor.isVetoChair) {
    return `A hard constraint is recorded under the ${run.veto.statute}: ${run.veto.clause}`;
  }
  const flagged = run.checklist.filter((c) => c.status !== 'clear');
  if (!flagged.length) {
    return 'No hard constraint is recorded against this proposal.';
  }
  const relevant = flagged.filter((c) =>
    actor.hardConstraints.some((h) => h.toLowerCase().includes(c.short.toLowerCase()) || c.framework.toLowerCase().includes(h.slice(0, 18).toLowerCase())),
  );
  const cited = (relevant.length ? relevant : flagged).slice(0, 2);
  return cited
    .map((c) => `${c.framework} is ${c.status === 'violated' ? 'recorded as violated' : 'recorded as at risk'}: ${c.basis}`)
    .join(' ');
}

function movementPhrase(delta: number): string {
  if (Math.abs(delta) < 0.02) return 'holds its position';
  if (delta > 0) return `moves ${signed(delta)} toward support`;
  return `moves ${signed(delta)} toward opposition`;
}

/**
 * Deterministic, informed entry for one seat in one round.
 * Used when no language model is available, and as the fallback text.
 */
export function composeSeatEntry(
  run: Pick<SimulationRun, 'seed' | 'checklist' | 'veto'>,
  round: number,
  actor: Actor,
  stance: number,
  delta: number,
  bucket: StanceBucket,
): string {
  const category = CATEGORY_BY_ID[run.seed.categoryId].label;
  const axis = dominantAxis(actor, stance);
  const position = positionLabel(bucket);
  if (round === 1) {
    return [
      `${actor.name} opens ${position} at ${signed(stance)}.`,
      `Reading of the ${category.toLowerCase()} proposal: the consideration that most governs this seat is ${axis.name.toLowerCase()}.`,
      constraintSentence(run, actor),
      `This seat would support the proposal if: ${actor.qa.support}`,
    ].join(' ');
  }

  if (round === 2) {
    const influencer = strongestInfluencer(actor.id);
    const influenceNote = influencer
      ? `The seat with the strongest recorded influence on this position is ${influencer.name}.`
      : 'This seat records no incoming influence from the other seats.';
    const counselNote =
      run.veto && !actor.isVetoChair
        ? `Legal Counsel has placed a constraint under the ${run.veto.statute} on the record.`
        : '';
    return [
      `${actor.name} ${movementPhrase(delta)} and is now ${position} at ${signed(stance)}.`,
      'This examination responds to the opening record.',
      influenceNote,
      counselNote,
    ]
      .filter(Boolean)
      .join(' ');
  }

  if (round === 3) {
    return [
      `${actor.name} is ${position} at ${signed(stance)} (${movementPhrase(delta)}).`,
      `Condition that would change this position: ${actor.qa.support}`,
      `Limit this seat will not cross: ${actor.qa.limit}`,
    ].join(' ');
  }

  return [
    `${actor.name} closes ${position} at ${signed(stance)}.`,
    `Remaining reservation: ${actor.qa.limit}`,
    run.veto
      ? `The constraint under the ${run.veto.statute} remains on the record.`
      : 'No hard constraint is recorded.',
  ].join(' ');
}

function seatHeading(actorId: ActorId): string {
  const actor = ACTOR_BY_ID[actorId];
  return `### ${actor.name}`;
}

function messageBlock(message: ChatMessage): string {
  if (message.kind === 'veto' && message.veto) {
    return [
      '### Legal constraint',
      '',
      `- Statute: ${message.veto.statute}`,
      `- Finding: ${message.veto.clause}`,
      `- Effect recorded: the proposal as written cannot proceed until the constraint is cured.`,
      '',
    ].join('\n');
  }
  if (!message.actorId) return '';
  const actor = ACTOR_BY_ID[message.actorId];
  const bucket = message.bucket ?? 'cautious';
  return [
    seatHeading(message.actorId),
    '',
    `- Seat: ${actor.shortName}`,
    `- Position: ${positionLabel(bucket)} (${signed(message.stance)})`,
    `- Change this round: ${signed(message.delta)}`,
    message.tag ? `- Note: ${message.tag}` : null,
    '',
    message.text,
    '',
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export interface RecordOptions {
  /** Include rounds up to and including this number. Default: all rounds present. */
  throughRound?: number;
  /** Include only these message ids (live reveal). */
  revealedIds?: ReadonlySet<string>;
  includeArbiter?: boolean;
}

export function buildRecordMarkdown(run: SimulationRun, options: RecordOptions = {}): string {
  const through = options.throughRound ?? run.rounds.length;
  const includeArbiter = options.includeArbiter ?? true;
  const category = CATEGORY_BY_ID[run.seed.categoryId];
  const lines: string[] = [
    '# Deliberation record',
    '',
    `- Record: ${run.seedHash}`,
    `- Proposal: ${run.seed.text}`,
    `- Category: ${category.label}`,
    `- Scale: financial ${run.seed.sliders.financial}, member impact ${run.seed.sliders.member}, regulatory exposure ${run.seed.sliders.regulatory}, timeline ${run.seed.sliders.timeline}`,
    '',
    'Each seat writes to this record. Later rounds respond to entries already filed.',
    '',
  ];

  for (const round of run.rounds) {
    if (round.round > through) break;
    const messages = options.revealedIds
      ? round.messages.filter((m) => options.revealedIds!.has(m.id))
      : round.messages;
    if (options.revealedIds && messages.length === 0) continue;
    lines.push(`## Round ${round.round} — ${ROUND_NAMES[round.round - 1]}`);
    lines.push('');
    lines.push(ROUND_BRIEFS[round.round - 1]);
    lines.push('');
    for (const message of messages) {
      const block = messageBlock(message);
      if (block) lines.push(block);
    }
  }

  if (includeArbiter && through >= run.rounds.length && !options.revealedIds) {
    lines.push('## Arbiter report');
    lines.push('');
    lines.push(run.arbiterReport || buildArbiterReport(run));
    lines.push('');
  } else if (includeArbiter && options.revealedIds && through >= run.rounds.length) {
    const last = run.rounds[run.rounds.length - 1];
    const complete = last.messages.every((m) => options.revealedIds!.has(m.id));
    if (complete) {
      lines.push('## Arbiter report');
      lines.push('');
      lines.push(run.arbiterReport || buildArbiterReport(run));
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

function countPositions(stances: number[]): { favour: number; undecided: number; opposed: number } {
  let favour = 0;
  let undecided = 0;
  let opposed = 0;
  for (const s of stances) {
    if (s > 0.15) favour += 1;
    else if (s < -0.15) opposed += 1;
    else undecided += 1;
  }
  return { favour, undecided, opposed };
}

/** Restate the completed record. No added judgment. */
export function buildArbiterReport(run: Pick<SimulationRun, 'seed' | 'seedHash' | 'rounds' | 'checklist' | 'veto' | 'forecast'>): string {
  const finalRound = run.rounds[run.rounds.length - 1];
  const counts = countPositions(finalRound.stances);
  const forecast = run.forecast;
  const lines: string[] = [
    'The arbiter relays the completed record. No further judgment is added.',
    '',
    `Proposal: ${run.seed.text}`,
    `Category: ${CATEGORY_BY_ID[run.seed.categoryId].label}`,
    `Record: ${run.seedHash}`,
    '',
    '## Legal findings',
  ];

  for (const check of run.checklist) {
    lines.push(`- ${check.framework}: ${check.status}. ${check.basis}`);
  }
  if (run.veto) {
    lines.push(`- Constraint in effect: ${run.veto.statute}. ${run.veto.clause}`);
  }

  lines.push('', '## Closing positions');
  for (const actor of ACTORS) {
    const message = finalRound.messages.find((m) => m.kind === 'chat' && m.actorId === actor.id);
    const stance = finalRound.stances[ACTOR_INDEX[actor.id]];
    const bucket = message?.bucket ?? (stance > 0.15 ? 'support' : stance < -0.15 ? 'oppose' : 'cautious');
    lines.push(`- ${actor.name}: ${positionLabel(bucket)} (${signed(stance)}). ${message?.text ?? 'No closing entry was filed.'}`);
  }

  lines.push(
    '',
    '## Distribution',
    `- In favour: ${counts.favour}`,
    `- Undecided: ${counts.undecided}`,
    `- Opposed: ${counts.opposed}`,
    '',
    '## Model estimate',
    `- Estimated probability of adoption: ${forecast.probability} percent.`,
    `- Band recorded by the model: ${forecast.band.label} (${forecast.band.range[0]}–${forecast.band.range[1]} percent).`,
    '- Basis: influence-weighted final positions of the Board, the Members’ Assembly, the City, MMAH, and CMHC, adjusted by the count of seats above +0.30 and below −0.30.',
    '- This figure is a model output. It is not a vote count and not a prediction that a decision will occur.',
  );

  const gatekeepers = GATEKEEPERS.map((id) => {
    const stance = finalRound.stances[ACTOR_INDEX[id]];
    return `${ACTOR_BY_ID[id].shortName} ${signed(stance)}`;
  });
  lines.push(`- Gatekeeper positions: ${gatekeepers.join('; ')}.`);

  const disagreements = ACTORS.filter((_, i) => finalRound.stances[i] < -0.15);
  lines.push('', '## Unresolved disagreement');
  if (!disagreements.length) {
    lines.push('- No seat closed opposed.');
  } else {
    for (const actor of disagreements) {
      lines.push(`- ${actor.name} closed opposed. Limit on file: ${actor.qa.limit}`);
    }
  }

  lines.push(
    '',
    'The statements above are the seats’ own entries. The arbiter does not rank them and does not advise a course of action.',
  );
  return lines.join('\n');
}

/** Fill record fields on a run, including records restored from older storage. */
export function ensureRecord(run: SimulationRun): SimulationRun {
  if (!run.forecast) return run;
  run.arbiterReport = buildArbiterReport(run);
  run.recordMarkdown = buildRecordMarkdown(run);
  return run;
}

export function factualSummary(forecast: ForecastResult, veto: VetoInfo | null, final: number[]): string {
  const counts = countPositions(final);
  const constraint = veto
    ? ` A legal constraint is recorded under the ${veto.statute}.`
    : '';
  return (
    `Model estimate: ${forecast.probability} percent (${forecast.band.label}, ${forecast.band.range[0]}–${forecast.band.range[1]} percent). ` +
    `Closing positions: ${counts.favour} in favour, ${counts.undecided} undecided, ${counts.opposed} opposed.` +
    constraint
  );
}
