// k6 load test: people search and fetch through the gateway.
// Run: k6 run -e API_URL=http://localhost:8080 loadtest/search.js
import http from 'k6/http';
import { check } from 'k6';

const API = __ENV.API_URL || 'http://localhost:8080';
const PEOPLE = ['ana.petrovic', 'marko.ilic', 'lena.gruber', 'jonas.keller'];
const QUERIES = [
  'Who knows Keycloak and token exchange?',
  'How should I review code written by an AI assistant?',
  'travel and expenses policy',
  'Kubernetes platform guidelines',
  'EU AI Act logging and human oversight',
];

export const options = {
  vus: 10,
  duration: '20s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:search}': ['p(95)<800'],
    'http_req_duration{name:fetch}': ['p(95)<800'],
  },
};

export function setup() {
  return PEOPLE.map((person) => {
    const response = http.post(`${API}/broker/login`, JSON.stringify({ person, client: 'coding-agent' }), {
      headers: { 'Content-Type': 'application/json' },
    });
    return response.json('access_token');
  });
}

export default function (tokens) {
  const token = tokens[__VU % tokens.length];
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const query = QUERIES[__ITER % QUERIES.length];
  const search = http.post(`${API}/api/search`, JSON.stringify({ query }), {
    headers,
    tags: { name: 'search' },
  });
  check(search, { 'search 200': (r) => r.status === 200 });
  const first = search.json('results.0.id');
  if (first) {
    const fetched = http.post(`${API}/api/fetch`, JSON.stringify({ id: first }), {
      headers,
      tags: { name: 'fetch' },
    });
    // 403 is a valid policy answer (e.g. a contractor), not a failure of the gateway
    check(fetched, { 'fetch answered': (r) => r.status === 200 || r.status === 403 });
  }
}
