import type { SimulationRun } from '@/engine';
import { ensureRecord } from '@/engine';
import MarkdownRecord from '@/components/report/MarkdownRecord';

/** The arbiter's relay of the completed record. */
export default function ArbiterReport({ run }: { run: SimulationRun }) {
  const record = ensureRecord(run);

  return (
    <section aria-label="Arbiter report" className="mt-10 rounded-2xl border border-gray-200 bg-surface p-8 shadow-paper-soft max-md:p-6">
      <p className="mono-label text-[11px] text-gray-500">ARBITER REPORT</p>
      <h2 className="mt-3 font-display text-[28px] font-medium leading-9 text-ink">
        The record, relayed as filed.
      </h2>
      <div className="mt-5">
        <MarkdownRecord markdown={record.arbiterReport} />
      </div>
    </section>
  );
}
