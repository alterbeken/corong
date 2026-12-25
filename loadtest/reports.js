// A few people reading their reports at the same time. Run it with make loadtest,
// docs/performance.md says what has to be running and what came out.
import { check, fail, sleep } from 'k6'
import exec from 'k6/execution'
import http from 'k6/http'

const baseUrl = __ENV.BASE_URL || 'http://corong-loadtest-api:8080'
// One of the demo accounts of cmd/seed.
const account = {
  email: __ENV.EMAIL || 'pemilik@biliar.example',
  password: __ENV.PASSWORD || 'kopi tubruk pagi',
}

const periods = { '30d': 30, '90d': 90, '12m': 365 }
const reports = ['overview', 'funnel', 'timeseries', 'by-source', 'by-partner', 'response-time']

// Naming a group of requests here also makes it a line in the summary.
const target = ['p(95)<300']
const thresholds = {
  http_req_failed: ['rate==0'],
  checks: ['rate==1'],
  'http_req_duration{kind:report}': target,
  'http_req_duration{kind:leads}': target,
  // Checking a password is slow on purpose. The number is only here to be shown.
  'http_req_duration{kind:sign-in}': ['p(95)<5000'],
}
for (const period of Object.keys(periods)) {
  thresholds[`http_req_duration{kind:report,period:${period}}`] = target
  for (const report of reports) {
    thresholds[`http_req_duration{kind:report,period:${period},report:${report}}`] = target
  }
}

const duration = __ENV.DURATION || '5m'

export const options = {
  setupTimeout: '5m',
  scenarios: {
    readers: { executor: 'constant-vus', exec: 'read', vus: Number(__ENV.VUS || 10), duration },
    sign_ins: {
      executor: 'constant-arrival-rate',
      exec: 'signIn',
      rate: 12,
      timeUnit: '1m',
      duration,
      preAllocatedVUs: 2,
    },
  },
  thresholds,
  summaryTrendStats: ['count', 'med', 'p(95)', 'max'],
}

export function signIn() {
  const response = http.post(`${baseUrl}/api/v1/auth/login`, JSON.stringify(account), {
    headers: { 'Content-Type': 'application/json' },
    tags: { kind: 'sign-in' },
  })
  if (!check(response, { 'signed in': ({ status }) => status === 200 })) {
    fail(`the sign-in answered ${response.status}`)
  }
  return response.json('access_token')
}

const day = (daysAgo) =>
  // The reports count days in the timezone of the organization, which is Jakarta.
  new Date(Date.now() + 7 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10)

// What the web app asks for when someone opens the overview, all at once.
function overview(token, period, source, kind = 'report') {
  const query = `from=${day(periods[period] - 1)}&to=${day(0)}&compare=previous${source}`
  const granularity = period === '12m' ? 'month' : 'day'
  const paths = {
    overview: `overview?${query}`,
    funnel: `funnel?${query}`,
    timeseries: `timeseries?${query}&metric=leads&granularity=${granularity}`,
    'by-source': `breakdown?${query}&by=source`,
    'by-partner': `breakdown?${query}&by=partner`,
    'response-time': `response-time?${query}`,
  }
  return http.batch(
    reports.map((report) => ({
      method: 'GET',
      url: `${baseUrl}/api/v1/analytics/${paths[report]}`,
      params: {
        headers: { Authorization: `Bearer ${token}` },
        tags: { kind, report, period, name: report },
      },
    })),
  )
}

function leads(token, cursor) {
  const after = cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`
  return http.get(`${baseUrl}/api/v1/leads?limit=50${after}`, {
    headers: { Authorization: `Bearer ${token}` },
    tags: { kind: 'leads', name: 'leads' },
  })
}

const answered = (response) => check(response, { 'answered 200': ({ status }) => status === 200 })

// Reads everything twice, one after the other, so the readers do not wait for the disk.
// That is not in the numbers.
export function setup() {
  const token = signIn()
  const sources = http
    .get(`${baseUrl}/api/v1/sources`, { headers: { Authorization: `Bearer ${token}` } })
    .json('items')
  if (!sources || sources.length === 0) fail('there are no sources, was the database seeded?')
  const source = `&source_id=${sources[0].id}`
  for (const period of [...Object.keys(periods), ...Object.keys(periods)]) {
    overview(token, period, '', 'warm-up')
    overview(token, period, source, 'warm-up')
  }
  return { source }
}

const think = () => {
  sleep(1 + Math.random() * 2)
}

let token
let signedInAt = 0

export function read({ source }) {
  // An access token lasts 15 minutes.
  if (Date.now() - signedInAt > 10 * 60_000) {
    // Not all in the same moment.
    sleep(Math.random() * 3)
    token = signIn()
    signedInAt = Date.now()
  }
  // Half of the time for one source. Everyone starts somewhere else.
  const turn = exec.vu.idInTest + exec.vu.iterationInScenario
  const period = Object.keys(periods)[turn % 3]
  overview(token, period, turn % 2 === 0 ? '' : source).forEach(answered)
  think()

  let cursor
  for (let page = 0; page < 3; page++) {
    const response = leads(token, cursor)
    if (!answered(response)) return
    cursor = response.json('next_cursor')
    if (!cursor) return
    think()
  }
}
