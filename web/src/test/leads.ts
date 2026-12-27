import type { components } from '../lib/api/schema.gen'

type Schemas = components['schemas']

export const whatsapp: Schemas['Source'] = {
  id: '0197a1c0-0000-7000-8000-0000000000a1',
  name: 'WhatsApp',
  kind: 'whatsapp',
}
export const instagram: Schemas['Source'] = {
  id: '0197a1c0-0000-7000-8000-0000000000a2',
  name: 'Iklan Instagram',
  kind: 'ads',
}
export const darma: Schemas['Partner'] = {
  id: '0197a1c0-0000-7000-8000-0000000000b1',
  name: 'Tukang Pak Darma',
  active: true,
}
export const selaras: Schemas['Partner'] = {
  id: '0197a1c0-0000-7000-8000-0000000000b2',
  name: 'Bangun Selaras',
  active: false,
}

export const rizal: Schemas['Lead'] = {
  id: '0197a1c0-0000-7000-8000-0000000000c1',
  external_id: 'WEB-1047',
  contact_name: 'Rizal Hutagalung',
  contact_phone: null,
  source: { id: instagram.id, name: instagram.name },
  partner: { id: darma.id, name: darma.name },
  value_idr: 11_830_000,
  stage: 'contacted',
  created_at: '2026-11-03T12:42:00Z',
  first_contacted_at: '2026-11-03T13:29:00Z',
  stage_since: '2026-11-03T13:29:00Z',
  closed_at: null,
  follow_up_on: null,
}

export const rizalDetail: Schemas['LeadDetail'] = {
  lead: rizal,
  events: [
    {
      id: 1,
      stage_to: 'new',
      occurred_at: '2026-11-03T12:42:00Z',
      actor_kind: 'import',
      actor_name: 'november.csv',
      value_idr: null,
    },
    {
      id: 2,
      stage_from: 'new',
      stage_to: 'contacted',
      occurred_at: '2026-11-03T13:29:00Z',
      actor_kind: 'user',
      actor_name: 'Bagus Hidayat',
      value_idr: 11_830_000,
    },
  ],
  notes: [],
  has_phone: true,
  same_phone_leads: 2,
}
