#!/usr/bin/env node
// Regression gate for the weekly precheck load test (TASKS.md §2.5g).
//
// Reads the latest k6 summary and the most recent committed baseline under
// load/baselines/. Fails if P99 latency has regressed by more than 20% or the
// error rate crossed the 0.1% threshold.
//
// Usage:
//   node load/compare-baseline.mjs [--summary <path>] [--baselines-dir <dir>] [--threshold 0.20]

import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {
    summary: 'load/baselines/precheck-latest.json',
    baselinesDir: 'load/baselines',
    threshold: 0.20,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--summary') args.summary = argv[++i];
    else if (a === '--baselines-dir') args.baselinesDir = argv[++i];
    else if (a === '--threshold') args.threshold = Number(argv[++i]);
  }
  return args;
}

function extractMetrics(summary) {
  const m = summary.metrics ?? {};
  const dur = m.http_req_duration?.values ?? {};
  const failed = m.http_req_failed?.values ?? {};
  const p99 = dur['p(99)'] ?? dur.p99;
  const errorRate = failed.rate;
  if (p99 == null || errorRate == null) {
    throw new Error('Could not find http_req_duration p(99) / http_req_failed rate in summary.');
  }
  return { p99, errorRate };
}

function findPreviousBaseline(baselinesDir, excludeName) {
  if (!fs.existsSync(baselinesDir)) return null;
  const candidates = fs.readdirSync(baselinesDir)
    .filter((f) => /^precheck-\d{4}-\d{2}-\d{2}.*\.json$/.test(f))
    .filter((f) => f !== excludeName)
    .sort()
    .reverse();
  if (candidates.length === 0) return null;
  const name = candidates[0];
  const content = JSON.parse(fs.readFileSync(path.join(baselinesDir, name), 'utf8'));
  return { name, content };
}

function main() {
  const { summary: summaryPath, baselinesDir, threshold } = parseArgs(process.argv);
  if (!fs.existsSync(summaryPath)) {
    console.error(`summary file not found: ${summaryPath}`);
    process.exit(2);
  }
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  const current = extractMetrics(summary);

  const previous = findPreviousBaseline(baselinesDir, path.basename(summaryPath));
  if (!previous) {
    console.log(`No prior baseline found in ${baselinesDir} — recording current run as the first baseline.`);
    console.log(`current: P99=${current.p99.toFixed(2)}ms error_rate=${(current.errorRate * 100).toFixed(4)}%`);
    return;
  }

  const prior = extractMetrics(previous.content);
  const p99Delta = prior.p99 === 0 ? Infinity : (current.p99 - prior.p99) / prior.p99;

  console.log(`previous baseline: ${previous.name}`);
  console.log(`  P99=${prior.p99.toFixed(2)}ms error_rate=${(prior.errorRate * 100).toFixed(4)}%`);
  console.log(`current run:`);
  console.log(`  P99=${current.p99.toFixed(2)}ms error_rate=${(current.errorRate * 100).toFixed(4)}%`);
  console.log(`P99 delta: ${(p99Delta * 100).toFixed(2)}%  (regression threshold: ${(threshold * 100).toFixed(0)}%)`);

  const problems = [];
  if (p99Delta > threshold) {
    problems.push(`P99 regressed by ${(p99Delta * 100).toFixed(2)}% (> ${(threshold * 100).toFixed(0)}%)`);
  }
  if (current.errorRate >= 0.001) {
    problems.push(`error rate ${(current.errorRate * 100).toFixed(4)}% exceeds 0.1% SLO`);
  }

  if (problems.length > 0) {
    console.error('\nREGRESSION DETECTED:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log('\nNo regression detected.');
}

main();
