import { Given, When, Then } from '@cucumber/cucumber';
import { createElement } from 'react';
import type { DndWorld } from '../../steps/support/world.js';
import type { Row } from '../../steps/support/stateful-supabase.js';

// ---------------------------------------------------------------------------
// AI session recap: render-app seam, all @future.
//
// Givens build up a sessions row; the When renders the real SessionDetail
// against the stateful store. The recap service is stubbed as
// supabase.functions.invoke('session-recap', { body }) on the same client the
// page is esmocked with, so a call is recorded the moment the app makes one.
// ---------------------------------------------------------------------------

interface InvokeCall {
  readonly name: string;
  readonly body: unknown;
}

interface RecapState {
  session: Row;
  reply: string | null;
  fail: boolean;
  calls: InvokeCall[];
}

type RecapWorld = DndWorld & { recap: RecapState };

const CAMPAIGN_SLUG = 'sunless-citadel';
const SESSION_SLUG = 'into-the-ravine';

function state(world: DndWorld): RecapState {
  const w = world as RecapWorld;
  if (!w.recap) throw new Error('Setup error: Background did not seed a session');
  return w.recap;
}

function storedSession(world: DndWorld): Row {
  const row = (world.db.rows('sessions') as Row[]).find((s) => s.id === 'recap-session');
  if (!row) throw new Error('Setup error: seeded session not found in the store');
  return row;
}

function stubRecapService(world: DndWorld): void {
  const s = state(world);
  (world.statefulSupabase as { functions?: unknown }).functions = {
    invoke: async (name: string, opts?: { body?: unknown }) => {
      s.calls.push({ name, body: opts?.body });
      if (s.fail) return { data: null, error: { message: 'recap service unavailable' } };
      return { data: { recap: s.reply ?? '' }, error: null };
    },
  };
}

async function renderSession(world: DndWorld) {
  const s = state(world);
  world.db.seed('campaigns', [
    {
      id: 'recap-camp',
      slug: CAMPAIGN_SLUG,
      previous_slugs: [],
      name: 'Sunless Citadel',
      status: 'active',
      archived_at: null,
      allowed_source_books: ['phb-2024'],
    },
  ]);
  world.db.seed('sessions', [s.session]);
  world.db.seed('encounters', []);
  stubRecapService(world);

  const useSessionsMod = await world.esmockWithSupabase('@/hooks/useSessions');
  const useEncountersMod = await world.esmockWithSupabase('@/hooks/useEncounters');
  const mod = await world.esmockWithSupabase('@/pages/SessionDetail', {
    '@/hooks/useSessions': useSessionsMod,
    '@/hooks/useEncounters': useEncountersMod,
    '@/hooks/usePageTitle': { usePageTitle: () => undefined },
  });
  const SessionDetail = mod.default as () => React.ReactElement;
  const router = (await import('react-router-dom')) as typeof import('react-router-dom');
  const tree = createElement(
    router.Routes,
    null,
    createElement(router.Route, {
      path: '/campaign/:campaignSlug/session/:sessionSlug',
      element: createElement(SessionDetail),
    })
  );
  const r = await world.renderRoute(`/campaign/${CAMPAIGN_SLUG}/session/${SESSION_SLUG}`, tree);
  await r.rtl.waitFor(() => {
    if (!document.body.textContent?.includes('Into the Ravine')) throw new Error('session page not ready');
  });
  return r;
}

function buttons(): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll('button')) as HTMLButtonElement[];
}

function findButton(pattern: RegExp, what: string): HTMLButtonElement {
  const btn = buttons().find((b) => pattern.test((b.textContent ?? '') + (b.getAttribute('aria-label') ?? '')));
  if (!btn) {
    throw new Error(`Expected a "${what}" control on the session page, but none was rendered`);
  }
  return btn;
}

async function click(world: DndWorld, pattern: RegExp, what: string): Promise<void> {
  const r = world.renderRouteResult!;
  const btn = findButton(pattern, what);
  await r.rtl.act(async () => {
    r.rtl.fireEvent.click(btn);
  });
}

/** Visible text plus the current values of every text field (drafts may render in a textarea). */
function pageText(): string {
  const fields = Array.from(document.querySelectorAll('textarea, input')) as HTMLInputElement[];
  return [document.body.textContent ?? '', ...fields.map((f) => f.value)].join('\n');
}

function lastRecapBody(world: DndWorld): Record<string, unknown> {
  const call = state(world)
    .calls.filter((c) => c.name === 'session-recap')
    .pop();
  if (!call) throw new Error('Expected a call to the "session-recap" service, but none was made');
  return (call.body ?? {}) as Record<string, unknown>;
}

// --- Givens -----------------------------------------------------------------

Given('a campaign named {string} with a session named {string}', function (this: DndWorld, _c: string, name: string) {
  (this as RecapWorld).recap = {
    session: {
      id: 'recap-session',
      slug: SESSION_SLUG,
      previous_slugs: [],
      campaign_id: 'recap-camp',
      session_number: 1,
      name,
      date: '2026-12-01',
      summary: null,
      experience_awarded: 0,
      loot: [],
      notes: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
    reply: null,
    fail: false,
    calls: [],
  };
});

Given('the session has DM notes {string}', function (this: DndWorld, notes: string) {
  state(this).session.notes = notes;
});

Given('the session has no DM notes', function (this: DndWorld) {
  state(this).session.notes = null;
});

Given('the session summary is {string}', function (this: DndWorld, summary: string) {
  state(this).session.summary = summary;
});

Given('the session awarded {int} experience', function (this: DndWorld, xp: number) {
  state(this).session.experience_awarded = xp;
});

Given('the session loot includes {string}', function (this: DndWorld, item: string) {
  const s = state(this).session;
  s.loot = [
    ...((s.loot as Row[]) ?? []),
    { id: `loot-${item}`, item_name: item, quantity: 1, gold_value: 0, awarded_to: '' },
  ];
});

Given('the recap service will reply {string}', function (this: DndWorld, reply: string) {
  state(this).reply = reply;
});

Given('the recap service will fail', function (this: DndWorld) {
  state(this).fail = true;
});

// --- Whens ------------------------------------------------------------------

When('the DM opens the session', async function (this: DndWorld) {
  await renderSession(this);
});

When('the DM generates a recap', async function (this: DndWorld) {
  await renderSession(this);
  await click(this, /generate recap/i, 'Generate recap');
});

When('the DM accepts the recap draft', async function (this: DndWorld) {
  await click(this, /accept|use (this )?recap/i, 'Accept recap');
});

When('the DM discards the recap draft', async function (this: DndWorld) {
  await click(this, /discard/i, 'Discard recap');
});

// --- Thens ------------------------------------------------------------------

Then('the recap service was sent the session notes', function (this: DndWorld) {
  const body = lastRecapBody(this);
  const notes = state(this).session.notes;
  if (body.notes !== notes) {
    throw new Error(`Expected the recap request to carry notes "${notes}", got ${JSON.stringify(body.notes)}`);
  }
});

Then('the recap service was sent {int} experience', function (this: DndWorld, xp: number) {
  const body = lastRecapBody(this);
  if (body.experience_awarded !== xp) {
    throw new Error(`Expected experience_awarded ${xp} in the recap request, got ${JSON.stringify(body)}`);
  }
});

Then('the recap service was sent the loot {string}', function (this: DndWorld, item: string) {
  const loot = (lastRecapBody(this).loot ?? []) as { item_name?: string }[];
  if (!loot.some((l) => l.item_name === item)) {
    throw new Error(`Expected the recap request loot to include "${item}", got ${JSON.stringify(loot)}`);
  }
});

Then('the recap draft {string} is shown for review', async function (this: DndWorld, draft: string) {
  const r = this.renderRouteResult!;
  await r.rtl.waitFor(() => {
    if (!pageText().includes(draft)) throw new Error(`Expected the recap draft "${draft}" to be shown for review`);
  });
  findButton(/accept|use (this )?recap/i, 'Accept recap');
  findButton(/discard/i, 'Discard recap');
});

Then('the session summary is saved as {string}', async function (this: DndWorld, summary: string) {
  const r = this.renderRouteResult!;
  await r.rtl.waitFor(() => {
    const saved = storedSession(this).summary;
    if (saved !== summary) throw new Error(`Expected saved summary "${summary}", got ${JSON.stringify(saved)}`);
  });
});

Then('the session summary is still {string}', function (this: DndWorld, summary: string) {
  const saved = storedSession(this).summary;
  if (saved !== summary) throw new Error(`Expected summary to stay "${summary}", got ${JSON.stringify(saved)}`);
});

Then('the DM is asked to confirm replacing the existing summary', async function (this: DndWorld) {
  const r = this.renderRouteResult!;
  await r.rtl.waitFor(() => {
    const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]');
    if (!dialog || !/replace/i.test(dialog.textContent ?? '')) {
      throw new Error('Expected a confirmation dialog about replacing the existing summary');
    }
  });
});

Then('the generate recap control is disabled', function (this: DndWorld) {
  const btn = findButton(/generate recap/i, 'Generate recap');
  if (!btn.disabled) throw new Error('Expected the Generate recap control to be disabled when there are no notes');
});

Then('the DM sees that notes are needed to generate a recap', function (this: DndWorld) {
  if (!/notes[^.]{0,60}recap|recap[^.]{0,60}notes/i.test(document.body.textContent ?? '')) {
    throw new Error('Expected a hint that session notes are needed before a recap can be generated');
  }
});

Then('a recap error is shown', async function (this: DndWorld) {
  const r = this.renderRouteResult!;
  await r.rtl.waitFor(() => {
    const text = document.body.textContent ?? '';
    if (!/(fail|error|could ?n.?t)[^.]{0,60}recap|recap[^.]{0,60}(fail|error|could ?n.?t)/i.test(text)) {
      throw new Error('Expected an error message about the failed recap');
    }
  });
});
