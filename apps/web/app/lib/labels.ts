import { Verdict } from '@yato/contract';
import { m } from '~/paraglide/messages';

/**
 * Names of the contract's verdicts in the interface language. The contract
 * keeps `VERDICT_LABEL` in English for the API, the judge and exports; what
 * a page shows is a message.
 */

const VERDICT_NAMES: Record<Verdict, () => string> = {
  [Verdict.Q]: () => m.verdict_q(),
  [Verdict.JUDGING]: () => m.verdict_judging(),
  [Verdict.AC]: () => m.verdict_ac(),
  [Verdict.PE]: () => m.verdict_pe(),
  [Verdict.WA]: () => m.verdict_wa(),
  [Verdict.OLE]: () => m.verdict_ole(),
  [Verdict.RE]: () => m.verdict_re(),
  [Verdict.TLE]: () => m.verdict_tle(),
  [Verdict.MLE]: () => m.verdict_mle(),
  [Verdict.RF]: () => m.verdict_rf(),
  [Verdict.CE]: () => m.verdict_ce(),
  [Verdict.JE]: () => m.verdict_je(),
  [Verdict.SE]: () => m.verdict_se(),
};

/** "Memory Limit Exceeded", in the interface language. Its code (`VERDICT_SHORT`) is the same everywhere. */
export const verdictLabel = (verdict: Verdict): string => VERDICT_NAMES[verdict]();
