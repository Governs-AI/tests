// Baseline load test for precheck service (TASKS.md §2.5g).
//
// Scenario: ramp from 10 to 1000 RPS over 5 minutes against POST /api/v1/precheck.
// Thresholds: P99 < 50ms, error rate < 0.1%.
//
// Override defaults via env vars:
//   PRECHECK_BASE_URL   default http://localhost:3080 (docker-compose host port)
//   PRECHECK_API_KEY    default dev-key-change-me (matches tests/.env.example)
//   SUMMARY_PATH        default load/baselines/precheck-latest.json
//
// Usage:
//   k6 run load/precheck-baseline.js
//   PRECHECK_BASE_URL=http://localhost:3080 k6 run load/precheck-baseline.js

import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.2/index.js';

const BASE_URL = __ENV.PRECHECK_BASE_URL || 'http://localhost:3080';
const API_KEY = __ENV.PRECHECK_API_KEY || 'dev-key-change-me';
const SUMMARY_PATH = __ENV.SUMMARY_PATH || 'load/baselines/precheck-latest.json';

const decisionAllow = new Counter('precheck_decision_allow');
const decisionTransform = new Counter('precheck_decision_transform');
const decisionDeny = new Counter('precheck_decision_deny');

export const options = {
  discardResponseBodies: false,
  scenarios: {
    ramp_10_to_1000: {
      executor: 'ramping-arrival-rate',
      startRate: 10,
      timeUnit: '1s',
      preAllocatedVUs: 100,
      maxVUs: 2000,
      stages: [
        { target: 1000, duration: '5m' },
      ],
    },
  },
  thresholds: {
    // Per TASKS.md §2.5g acceptance: P99 < 50ms, error rate < 0.1%.
    http_req_duration: ['p(99)<50'],
    http_req_failed: ['rate<0.001'],
    checks: ['rate>0.999'],
  },
};

const samplePayloads = [
  {
    tool: 'web.fetch',
    scope: 'net.external',
    raw_text: 'Please fetch data from https://example.com for user@example.com',
    tags: ['research'],
  },
  {
    tool: 'db.read',
    scope: 'data.internal',
    raw_text: 'SELECT email, phone FROM users WHERE id = 42',
    tags: ['support'],
  },
  {
    tool: 'email.send',
    scope: 'comms.external',
    raw_text: 'Send summary to alice@example.com, cc +1-555-0134',
    tags: ['ops'],
  },
];

export default function () {
  const body = samplePayloads[Math.floor(Math.random() * samplePayloads.length)];
  const payload = JSON.stringify({
    ...body,
    corr_id: `k6-${__VU}-${__ITER}`,
  });

  const res = http.post(`${BASE_URL}/api/v1/precheck`, payload, {
    headers: {
      'Content-Type': 'application/json',
      'X-Governs-Key': API_KEY,
    },
    tags: { endpoint: 'precheck' },
  });

  const ok = check(res, {
    'status is 200': (r) => r.status === 200,
    'has decision': (r) => {
      try {
        return typeof r.json('decision') === 'string';
      } catch (_) {
        return false;
      }
    },
  });

  if (ok) {
    try {
      const decision = res.json('decision');
      if (decision === 'allow') decisionAllow.add(1);
      else if (decision === 'transform') decisionTransform.add(1);
      else if (decision === 'deny') decisionDeny.add(1);
    } catch (_) {
      // non-JSON body — already counted as a failed check above
    }
  }
}

export function handleSummary(data) {
  return {
    stdout: textSummary(data, { indent: '  ', enableColors: false }),
    [SUMMARY_PATH]: JSON.stringify(data, null, 2),
  };
}
