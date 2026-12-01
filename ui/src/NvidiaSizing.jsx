import React, { useMemo, useState } from 'react';
import { css } from '@emotion/react';
import {
  EuiAccordion, EuiBadge, EuiBasicTable, EuiButton, EuiButtonEmpty, EuiCallOut,
  EuiFieldNumber, EuiFlexGroup, EuiFlexItem, EuiFormRow, EuiPanel, EuiSpacer,
  EuiText, EuiTitle, useEuiTheme,
} from '@elastic/eui';
import { workloadAssessment } from './nvidiaSizingMath';

const num = (v, decimals = 1) => Number(v).toLocaleString('en-US', { maximumFractionDigits: decimals });
const whole = (v) => num(v, 0);
const tabular = css`font-variant-numeric: tabular-nums;`;
function downloadText(name, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function animate() { window.__nvidiaAnimateDeployment?.('ultra8'); }

function WorkloadCalculator({ profiles }) {
  const [demandRaw, setDemandRaw] = useState('100');
  const [reserveRaw, setReserveRaw] = useState('20');
  const demand = demandRaw.trim() === '' ? NaN : Number(demandRaw);
  const reserve = reserveRaw.trim() === '' ? NaN : Number(reserveRaw);
  const result = useMemo(() => workloadAssessment(profiles, demand, reserve), [profiles, demand, reserve]);
  const demandValid = Number.isFinite(demand) && demand >= 0;
  const reserveValid = Number.isFinite(reserve) && reserve >= 0 && reserve <= 50;
  const title = !result ? 'Enter a valid workload to compare' : result.matching?.id === 'ultra8'
    ? 'Start with the eight-B200 reference configuration'
    : result.matching ? 'Evaluate the higher-concurrency workload on the same node'
    : 'Benchmark higher concurrency on one node before sizing more hardware';
  const columns = [
    { name: <span>Pipelines<br />in flight</span>, field: 'concurrency', render: (v) => <strong>{v}</strong> },
    { name: <span>Observed<br />pipelines/hour</span>, field: 'observedPerHour', align: 'right', render: (v) => <span css={tabular}>{num(v)}</span> },
    { name: <span>With {reserveValid ? num(reserve) : '—'}% reserve<br />pipelines/hour</span>, field: 'comparisonBudget', align: 'right', render: (v) => <span css={tabular}>{num(v)}</span> },
    { name: <span>Demand /<br />observed rate</span>, field: 'demandFraction', align: 'right', render: (v) => <span css={tabular}>{num(v * 100)}%</span> },
  ];
  return <EuiPanel hasBorder paddingSize="l" data-test-subj="workload-calculator">
    <EuiBadge color="hollow">Workload comparison • no user-count extrapolation</EuiBadge>
    <EuiSpacer size="m" />
    <EuiTitle size="m"><h2>What workload do you need to process?</h2></EuiTitle>
    <EuiSpacer size="s" />
    <EuiText size="s"><p>Enter Attack Discovery pipelines per hour, including scheduled and analyst-triggered work. A pipeline here means generation → persistence/readback → factual review. User count alone does not specify inference demand, and this calculation does not include the other five workers.</p></EuiText>
    <EuiSpacer size="m" />
    <EuiFlexGroup gutterSize="l">
      <EuiFlexItem><EuiFormRow label="Required AD pipelines per hour" isInvalid={!demandValid} error={!demandValid ? 'Enter a nonnegative number.' : undefined} fullWidth>
        <EuiFieldNumber value={demandRaw} onChange={(e) => setDemandRaw(e.target.value)} min={0} step="any" fullWidth isInvalid={!demandValid} aria-label="Required AD pipelines per hour" />
      </EuiFormRow></EuiFlexItem>
      <EuiFlexItem><EuiFormRow label="Planning reserve (%)" helpText="Your assumption; this does not establish capacity." isInvalid={!reserveValid} error={!reserveValid ? 'Enter a number from 0 to 50.' : undefined} fullWidth>
        <EuiFieldNumber value={reserveRaw} onChange={(e) => setReserveRaw(e.target.value)} min={0} max={50} step="any" fullWidth isInvalid={!reserveValid} aria-label="Planning reserve percent" />
      </EuiFormRow></EuiFlexItem>
    </EuiFlexGroup>
    <EuiSpacer size="l" />
    <div aria-live="polite"><EuiCallOut color={result?.matching ? 'primary' : 'warning'} title={title}>
      {result ? <EuiText size="s"><p>{result.matching
        ? `Your ${num(demand)} pipelines/hour falls within the selected reserve-adjusted comparison budget at ${result.matching.concurrency} pipelines in flight. Use this as a supervised-pilot starting point and reproduce quality and latency with your own alert mix.`
        : `Your ${num(demand)} pipelines/hour exceeds these two reserve-adjusted observations. The tests stopped at ten pipelines in flight and did not establish the node’s saturation point. This is not evidence that another node is required.`}</p>
        <p>The measured load profiles used temporary candidate settings that were rolled back; both failed the historical quality gate. The restored configuration has separate six-worker functional evidence. These measurements do not promise that its throughput or output quality will match the candidates.</p></EuiText> : <p>Use nonnegative pipelines/hour and a reserve between 0% and 50%.</p>}
    </EuiCallOut></div>
    <EuiSpacer size="m" />
    {result && <><EuiBasicTable tableCaption="Your workload compared with two observations on the same eight-B200 node" items={result.rows} columns={columns} rowHeader="concurrency" responsiveBreakpoint="m" /><EuiSpacer size="m" /></>}
    <EuiFlexGroup gutterSize="s" wrap responsive={false}>
      <EuiFlexItem grow={false}><EuiButton size="s" iconType="download" disabled={!result} onClick={() => result && downloadText('alertzero-workload-comparison.json', { schema: 'alertzero-workload-comparison/v2', required_pipelines_per_hour: result.demand, assumed_reserve_percent: result.reservePercent, observations: result.rows.map((p) => ({ profile: p.id, concurrency: p.concurrency, observed_pipelines_per_hour: p.observedPerHour, comparison_budget_per_hour: p.comparisonBudget, mean_seconds: p.mean_s, sample_p95_seconds: p.p95_s })), scope: 'Two finite synthetic AD load tests on one 8-B200 node. Candidate settings rolled back; historical quality gates failed. No user, GPU, multi-node, or saturation-capacity extrapolation.' })}>Download workload comparison</EuiButton></EuiFlexItem>
      <EuiFlexItem grow={false}><EuiButtonEmpty size="s" iconType="play" onClick={animate}>Animate this setup</EuiButtonEmpty></EuiFlexItem>
    </EuiFlexGroup>
    <EuiSpacer size="m" />
    <EuiAccordion id="workload-formula" buttonContent="How this comparison is calculated" paddingSize="m"><EuiText size="s"><p>Observed hourly rate = completed pipelines ÷ measured test-window duration × 3,600. Comparison budget = observed hourly rate × (1 − your reserve percentage ÷ 100). The budget is a planning assumption applied to an observation; it is not a measured maximum or a latency forecast. Enter your own volumes directly, rather than deriving them from a default analysis frequency per user.</p></EuiText></EuiAccordion>
  </EuiPanel>;
}

function EightGpuObservations({ profiles }) {
  const { euiTheme } = useEuiTheme();
  const rows = profiles.filter((p) => ['ultra8', 'ultra8batch'].includes(p.id));
  const totals = rows.reduce((a, p) => ({ completed: a.completed + p.completed, calls: a.calls + p.token_usage.model_RPCs, input: a.input + p.token_usage.input_tokens, output: a.output + p.token_usage.output_tokens_including_reasoning, cached: a.cached + p.token_usage.cached_input_tokens_subset }), { completed: 0, calls: 0, input: 0, output: 0, cached: 0 });
  return <EuiPanel hasBorder paddingSize="l" id="measured-performance">
    <EuiTitle size="s"><h3>Synthetic AD workload, measured throughput</h3></EuiTitle>
    <EuiSpacer size="s" /><EuiText size="s"><p>Two observations on the same eight-B200 node, each completing 20 pipelines. Increasing the in-flight cap from five to ten increased observed throughput; the tests did not find a saturation limit. These rates are demonstrated observations for this synthetic workload, not node-capacity ceilings or production guarantees.</p></EuiText>
    <EuiSpacer size="m" />
    <EuiFlexGroup gutterSize="m">{rows.map((p) => <EuiFlexItem key={p.id}><EuiPanel hasBorder hasShadow={false} paddingSize="m">
      <EuiBadge color="hollow">{p.concurrency} pipelines in flight</EuiBadge><EuiSpacer size="m" />
      <EuiTitle size="m"><h4 css={tabular}>{num(p.rate * 60)} pipelines/hour</h4></EuiTitle><EuiSpacer size="s" />
      <EuiText size="s"><p><strong>{num(p.mean_s)} s</strong> mean · <strong>{num(p.p95_s)} s</strong> sample p95</p><p>20 / 20 completed. Historical core checks: {p.core_pass}/20; quality gate failed.</p></EuiText>
      <EuiSpacer size="s" /><div role="img" aria-label={`${num(p.rate * 60)} observed pipelines per hour; visual scale zero to 200`} css={css`height: ${euiTheme.size.m}; background: ${euiTheme.colors.backgroundBaseSubdued}; border-radius: ${euiTheme.border.radius.small}; overflow: hidden;`}><div css={css`width: ${p.rate * 60 / 2}%; height: 100%; background: ${euiTheme.colors.primary};`} /></div>
      <EuiSpacer size="s" /><EuiText size="xs" color="subdued">Same visual scale: 0–200 pipelines/hour.</EuiText>
    </EuiPanel></EuiFlexItem>)}</EuiFlexGroup>
    <EuiSpacer size="m" /><EuiText size="s"><p>Across these 40 pipelines: <strong>{num(totals.calls / totals.completed)} model calls</strong>, <strong>{whole(totals.input / totals.completed)} input tokens</strong> and <strong>{whole(totals.output / totals.completed)} output tokens</strong> per pipeline on average; <strong>{num(totals.cached / totals.input * 100)}%</strong> of input was reported as cached. Cached input is a subset of input, and output includes reasoning.</p><p>Agentic calls are prefill-heavy: about {whole(totals.input / totals.calls)} input tokens per model call in these AD tests. The ten-pipeline arm recorded 35.2 model requests/min and 913.5 output tokens/s, with a peak of 20 model requests in flight (five-pipeline arm: peak 15). Parallel reviews can fan out, so model-request concurrency differs from pipelines in flight. NVML “GPU busy” measures time active, not compute saturation; allocated model memory is not inference load.</p></EuiText>
    <EuiSpacer size="s" /><EuiCallOut size="s" color="warning" title="Throughput evidence and quality evidence have different scopes"><p>All four historical load-test candidates failed the original quality gate and were rolled back. Speed was measurable; those outcomes do not qualify the candidate output for unattended use. Six-worker functional results elsewhere in this report used the restored eight-GPU baseline with different settings.</p></EuiCallOut>
  </EuiPanel>;
}

function HistoricalEvidence({ profiles }) {
  const columns = [
    { name: 'Historical arm', field: 'label', render: (v, p) => <span><strong>{v}</strong><br />{p.concurrency} pipelines in flight</span> },
    { name: <span>Observed<br />pipelines/hour</span>, field: 'rate', align: 'right', render: (v) => num(v * 60) },
    { name: <span>Mean / sample<br />p95 (seconds)</span>, field: 'mean_s', align: 'right', render: (v, p) => `${num(v)} / ${num(p.p95_s)}` },
    { name: <span>NVML<br />time active</span>, field: 'gpu_busy', align: 'right', render: (v) => `${num(v)}%` },
    { name: <span>Core checks<br />/ 20</span>, field: 'core_pass', align: 'right', render: (v) => `${v}/20` },
  ];
  const tokenColumns = [
    { name: <span>Historical arm<br />/ cap</span>, field: 'label', render: (v, p) => `${v} / ${p.concurrency}` },
    { name: <span>Model<br />calls</span>, field: 'token_usage.model_RPCs', align: 'right', render: (v) => whole(v) },
    { name: <span>Input<br />tokens</span>, field: 'token_usage.input_tokens', align: 'right', render: (v) => whole(v) },
    { name: <span>Cached input<br />subset</span>, field: 'token_usage.cached_input_tokens_subset', align: 'right', render: (v) => whole(v) },
    { name: <span>Output<br />tokens</span>, field: 'token_usage.output_tokens_including_reasoning', align: 'right', render: (v) => whole(v) },
  ];
  return <EuiPanel hasBorder paddingSize="l"><EuiAccordion id="historical-load-tests" buttonContent="Inspect all four historical load-test arms and exact token totals" paddingSize="m"><EuiText size="s"><p>The two-GPU arm used Super 120B; the four- and eight-GPU arms used Ultra 550B with differing candidate settings. Tests were capped at five or ten pipelines. Their differences cannot establish GPU-scaling efficiency, equivalent quality, cost effectiveness, users per node, or H100/H200 performance. Every arm completed 20 pipelines and failed its historical quality gate.</p></EuiText><EuiSpacer size="m" /><EuiBasicTable tableCaption="Historical diagnostic arms, not a hardware scaling comparison" items={profiles} columns={columns} rowHeader="label" responsiveBreakpoint="m" /><EuiSpacer size="l" /><EuiTitle size="xs"><h3>Exact retained token totals</h3></EuiTitle><EuiSpacer size="m" /><EuiBasicTable tableCaption="Exact token totals for the four historical load tests" items={profiles} columns={tokenColumns} rowHeader="label" responsiveBreakpoint="m" /><EuiSpacer size="s" /><EuiText size="xs" color="subdued">Cached input is already included in input. Output includes visible output and reasoning. Separate native-worker and neutral-pair addenda are not included here.</EuiText></EuiAccordion></EuiPanel>;
}

function ServingAndContext() {
  return <EuiPanel hasBorder paddingSize="l">
    <EuiTitle size="s"><h3>Serving capacity and context: a separate comparison</h3></EuiTitle>
    <EuiSpacer size="m" />
    <EuiCallOut size="s" color="primary" title="NVIDIA-supplied raw serving benchmark • not reproduced in this evaluation">
      <p>NVIDIA reports 8,125 aggregate output tokens/s at 94 concurrent model requests using AIPerf on the same eight-B200 node with a 256K-context configuration: 745 ms median time to first token and 9.6 ms median inter-token latency. The prompt/output mix, run artifact and measurement definitions were not supplied with this feedback, so these figures are attributed to NVIDIA and kept separate from the AlertZero measurements. No workload-normalized speedup or customer capacity is inferred.</p>
    </EuiCallOut>
    <EuiSpacer size="m" />
    <EuiText size="s"><p><strong>Largest audited per-call prompt:</strong> 64,541 input tokens in a broader partial diagnostic run. Retained native-worker records reached 53,776 input tokens for AD and 43,323 for Forensics. The two published eight-GPU load tests reached 16,637 input tokens per call. These audited records stayed well below 256K; they do not establish coverage of every production prompt.</p><p><strong>Context recommendation:</strong> retain the restored 1M reference configuration for the documented baseline. A 256K context is a promising candidate to evaluate for greater request concurrency, but it has not passed the same six-worker functional, quality and load validation. The setup kit therefore keeps the restored configuration. Request a reproducible 1M-versus-256K AIPerf comparison and replay the customer’s largest complete prompt, output budget and tool sequence before adopting a shorter limit.</p><p>No reproducible 1M raw-serving result was retained, so a 1M throughput number is omitted. Request concurrency is not a count of users or agentic pipelines.</p></EuiText>
  </EuiPanel>;
}

export function NvidiaSizing({ profiles = [] }) {
  if (!profiles.length) return null;
  return <div><WorkloadCalculator profiles={profiles} /><EuiSpacer size="l" /><EightGpuObservations profiles={profiles} /><EuiSpacer size="l" /><ServingAndContext /><EuiSpacer size="l" /><HistoricalEvidence profiles={profiles} /></div>;
}
export default NvidiaSizing;
