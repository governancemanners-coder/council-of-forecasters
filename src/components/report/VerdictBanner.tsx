import type { SimulationRun, VerdictKey } from '@/engine';
import { CATEGORY_BY_ID } from '@/engine';
import type { EngineMeta } from '@/hooks/useSimulation';
import ProbabilityBand from '@/components/sim/ProbabilityBand';
import StatusChip from '@/components/sim/StatusChip';
import EngineChip from '@/components/simulator/EngineChip';
import { docketDate } from '@/components/report/docketText';
import { cn } from '@/lib/utils';

const VERDICT_TEXT: Record<VerdictKey, string> = {
  blocked: 'text-veto',
  unlikely: 'text-oppose',
  contested: 'text-persuade',
  likely: 'text-council',
  mandate: 'text-council-deep',
};

/** Header for the forecast: the proposal, the model estimate, and its basis. */
export default function VerdictBanner({
  run,
  meta = null,
}: {
  run: SimulationRun;
  meta?: EngineMeta | null;
}) {
  const { forecast, seed } = run;
  const category = CATEGORY_BY_ID[seed.categoryId];
  const veto = forecast.veto;
  const docket = `DELIBERATION RECORD · ${run.seedHash} · ${docketDate()} · 12 SEATS · 4 ROUNDS`;

  return (
    <section
      aria-label="Forecast record and model estimate"
      className={cn(
        'rounded-2xl bg-surface p-8 shadow-paper-soft max-md:p-6',
        veto ? 'border-2 border-veto' : 'border border-gray-200',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="mono-label text-gray-500">{docket}</p>
        {meta?.engine !== 'llm' && (
          <StatusChip variant="info" className="text-[10px]">
            DETERMINISTIC RECORD
          </StatusChip>
        )}
        <EngineChip meta={meta} />
      </div>

      <blockquote className="mt-6 border-l-[3px] border-council pl-5 text-lg leading-7 text-ink">
        {seed.text}
      </blockquote>
      <div className="mt-4 flex flex-wrap gap-2">
        <StatusChip variant="neutral">{category.label}</StatusChip>
        <StatusChip variant="neutral">FIN {seed.sliders.financial}</StatusChip>
        <StatusChip variant="neutral">MEM {seed.sliders.member}</StatusChip>
        <StatusChip variant="neutral">REG {seed.sliders.regulatory}</StatusChip>
        <StatusChip variant="neutral">TIME {seed.sliders.timeline}</StatusChip>
      </div>

      <div className="mt-10">
        <p className="mono-label text-[11px] text-gray-500">MODEL ESTIMATE</p>
        <h1
          className={cn(
            'mt-2 font-display text-[32px] font-medium leading-[1.15] tracking-[-0.015em] md:text-[40px]',
            VERDICT_TEXT[forecast.band.key],
          )}
        >
          {forecast.band.word}
        </h1>

        {veto ? (
          <div className="mt-5">
            <p className="text-base font-semibold leading-[26px] text-veto">
              Legal constraint under the {veto.statute}. The estimate is capped until the proposal is brought inside that constraint.
            </p>
            <p className="mt-2 text-[15px] leading-6 text-ink-soft">{veto.clause}</p>
          </div>
        ) : null}

        <div className="mt-6 max-w-[560px]">
          <ProbabilityBand
            probability={forecast.probability}
            band={veto ? undefined : forecast.band.range}
          />
          <p className="mono-label mt-2 text-[11px] text-gray-500">
            {veto
              ? `ESTIMATE ${forecast.probability}% — CAPPED WHILE THE CONSTRAINT STANDS`
              : `ESTIMATE ${forecast.probability}% · BAND ${forecast.band.range[0]}–${forecast.band.range[1]}%`}
          </p>
        </div>

        <p className="mt-6 max-w-[640px] text-base leading-[26px] text-ink-soft">{forecast.summary}</p>
      </div>
    </section>
  );
}
