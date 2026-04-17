import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.PRECHECK_BASE_URL || 'http://localhost:8080';
const API_KEY = __ENV.PRECHECK_API_KEY || 'dev-key-change-me';

export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-arrival-rate',
      startRate: 10,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 500,
      stages: [
        { target: 100, duration: '1m' },
        { target: 500, duration: '2m' },
        { target: 1000, duration: '2m' },
      ],
    },
  },
  thresholds: {
    http_req_duration: ['p(99)<50'],
    http_req_failed: ['rate<0.001'],
  },
};

export default function () {
  const payload = JSON.stringify({
    content: 'hello world',
    context: { user: 'load-test' },
  });
  const res = http.post(`${BASE_URL}/precheck`, payload, {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${API_KEY}`,
    },
  });
  check(res, {
    'status is 200': (r) => r.status === 200,
  });
}
