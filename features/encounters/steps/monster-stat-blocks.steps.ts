import { Given, When, Then } from '@cucumber/cucumber';
import { createElement } from 'react';
import type { DndWorld, RenderRouteResult } from '../../steps/support/world.js';
import type { Row } from '../../steps/support/stateful-supabase.js';

// ---------------------------------------------------------------------------
// Monster stat blocks — render-app + stateful-mock seam. All scenarios are @future:
// the `monsters` table, MonstersPage and EncounterDetail do not exist yet, so rendering
// fails with a "not built yet" error naming the missing module. Once they exist, the
// steps assert on the rendered DOM and on the stored rows.
//
// Stored shapes the spec assumes (seeded here, read back in assertions):
//   monsters: { id, campaign_id, name, challenge_rating ('1/4'), armor_class, hit_points,
//               abilities: { str, dex, con, int, wis, cha }, traits, actions, bonus_actions,
//               reactions: Entry[], legendary_actions: { per_round, actions: Entry[] } | null,
//               lair_actions: Entry[] }   where Entry = { name, description }
//   encounters.combatants[]: the existing Combatant plus `monster_id`.
// ---------------------------------------------------------------------------

const NOW = '2024-01-01T00:00:00Z';
const CAMPAIGN = { id: 'camp-ashfall', slug: 'ashfall', name: 'Ashfall' };

type Entry = { name: string; description: string };
interface MonsterRow extends Row {
  id: string;
  campaign_id: string;
  name: string;
}

function entry(name: string): Entry {
  return { name, description: `${name} description.` };
}

function monsters(world: DndWorld): MonsterRow[] {
  return world.db.rows('monsters') as MonsterRow[];
}

/** Create-or-patch a monster by name, so several Givens can build one stat block. */
function upsertMonster(world: DndWorld, name: string, patch: Partial<Row>, campaignId = CAMPAIGN.id): void {
  const rows = monsters(world);
  const existing = rows.find((m) => m.name === name && m.campaign_id === campaignId);
  const base: MonsterRow = existing ?? {
    id: `monster-${rows.length + 1}`,
    campaign_id: campaignId,
    name,
    challenge_rating: '1',
    armor_class: 12,
    hit_points: 10,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    traits: [],
    actions: [],
    bonus_actions: [],
    reactions: [],
    legendary_actions: null,
    lair_actions: [],
    created_at: NOW,
    updated_at: NOW,
  };
  const next = { ...base, ...patch } as MonsterRow;
  world.db.seed('monsters', existing ? rows.map((m) => (m === existing ? next : m)) : [...rows, next]);
}

function monster(world: DndWorld, name: string): MonsterRow {
  const m = monsters(world).find((r) => r.name === name);
  if (!m) throw new Error(`Setup error: no monster named "${name}"`);
  return m;
}

function seedEncounter(world: DndWorld, name: string, combatants: Row[] = []): void {
  world.db.seed('encounters', [
    {
      id: 'enc-1',
      campaign_id: CAMPAIGN.id,
      session_id: null,
      name,
      description: null,
      combatants,
      round: 1,
      status: combatants.length ? 'active' : 'planning',
      notes: null,
      created_at: NOW,
      updated_at: NOW,
    },
  ]);
}

function encounterCombatants(world: DndWorld): Row[] {
  const enc = world.db.rows('encounters')[0];
  if (!enc) throw new Error('Setup error: no encounter seeded');
  return (enc.combatants as Row[] | null) ?? [];
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/** esmock a page that may not exist yet; a missing module is the spec's red, said plainly. */
async function loadPage(world: DndWorld, modulePath: string, exportName: string): Promise<() => React.ReactElement> {
  const extra: Record<string, unknown> = {
    '@/hooks/usePageTitle': { usePageTitle: () => undefined },
    '@/hooks/useCampaignContext': {
      useCampaignContext: () => ({
        campaignSlug: CAMPAIGN.slug,
        campaignId: CAMPAIGN.id,
        setPageTitle: () => undefined,
      }),
    },
  };
  // Hook modules that talk to Supabase must be re-esmocked (shallow esmock; see docs/bdd.md).
  for (const hook of ['@/hooks/useMonsters', '@/hooks/useEncounters']) {
    try {
      extra[hook] = await world.esmockWithSupabase(hook);
    } catch {
      /* hook not built yet — the page import below reports the gap */
    }
  }
  let mod: Record<string, unknown>;
  try {
    mod = await world.esmockWithSupabase(modulePath, extra);
  } catch (e) {
    throw new Error(`Not built yet: ${modulePath} (${(e as Error).message.split('\n')[0]})`, { cause: e });
  }
  return (mod.default ?? mod[exportName]) as () => React.ReactElement;
}

async function renderAt(
  world: DndWorld,
  modulePath: string,
  exportName: string,
  pattern: string,
  url: string
): Promise<RenderRouteResult> {
  const Page = await loadPage(world, modulePath, exportName);
  const router = (await import('react-router-dom')) as typeof import('react-router-dom');
  const tree = createElement(
    router.Routes,
    null,
    createElement(router.Route, { path: pattern, element: createElement(Page) })
  );
  return world.renderRoute(url, tree);
}

function renderMonsters(world: DndWorld): Promise<RenderRouteResult> {
  return renderAt(
    world,
    '@/pages/MonstersPage',
    'MonstersPage',
    '/campaign/:campaignSlug/monsters',
    `/campaign/${CAMPAIGN.slug}/monsters`
  );
}

async function encounterPage(world: DndWorld): Promise<RenderRouteResult> {
  if (world.renderRouteResult && document.body.textContent?.includes(String(world.db.rows('encounters')[0]?.name))) {
    return world.renderRouteResult;
  }
  return renderAt(
    world,
    '@/pages/EncounterDetail',
    'EncounterDetail',
    '/campaign/:campaignSlug/encounter/:encounterId',
    `/campaign/${CAMPAIGN.slug}/encounter/enc-1`
  );
}

async function waitForText(r: RenderRouteResult, text: string): Promise<void> {
  await r.rtl.waitFor(() => {
    if (!document.body.textContent?.includes(text)) throw new Error(`"${text}" not shown`);
  });
}

async function click(r: RenderRouteResult, name: string | RegExp): Promise<void> {
  const button = await r.screen.findByRole('button', { name });
  await r.rtl.act(async () => {
    r.rtl.fireEvent.click(button);
  });
}

async function typeInto(el: HTMLElement, value: string): Promise<void> {
  const userEvent = (await import('@testing-library/user-event')).default;
  const user = userEvent.setup({ document });
  await user.clear(el);
  await user.type(el, value);
}

/** Open a monster's stat block from the Monsters page. */
async function openStatBlock(world: DndWorld, name: string): Promise<RenderRouteResult> {
  const r = await renderMonsters(world);
  await click(r, new RegExp(name));
  return r;
}

/** The section whose heading is `heading` (e.g. "Actions"), or null. */
function section(heading: string): HTMLElement | null {
  const h = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).find((el) => el.textContent?.trim() === heading);
  return (h?.closest('section') as HTMLElement | null) ?? null;
}

/** The list item (combatant row) that names `name` exactly. */
function combatantRow(r: RenderRouteResult, name: string): HTMLElement {
  const rows = r.screen.queryAllByRole('listitem') as HTMLElement[];
  const row = rows.find((li) => new RegExp(`(^|\\W)${name}(\\W|$)`).test(li.textContent ?? ''));
  if (!row) throw new Error(`No combatant row for "${name}"`);
  return row;
}

async function addToEncounter(world: DndWorld, name: string): Promise<void> {
  const r = await encounterPage(world);
  await click(r, 'Add monster');
  await click(r, new RegExp(`^${name}`));
}

// ---------------------------------------------------------------------------
// Givens
// ---------------------------------------------------------------------------

Given('the Dungeon Master is running the campaign {string}', function (this: DndWorld, name: string) {
  if (name !== CAMPAIGN.name) throw new Error(`These steps only seed "${CAMPAIGN.name}"`);
  const unlocked: string[] = JSON.parse(globalThis.localStorage.getItem('dnd_unlocked_campaigns') ?? '[]');
  globalThis.localStorage.setItem('dnd_unlocked_campaigns', JSON.stringify([...unlocked, CAMPAIGN.id, CAMPAIGN.slug]));
  this.db.seed('campaigns', [
    ...this.db.rows('campaigns'),
    {
      ...CAMPAIGN,
      previous_slugs: [],
      description: null,
      setting: null,
      status: 'active',
      theme: null,
      created_at: NOW,
      updated_at: NOW,
      archived_at: null,
      allowed_source_books: ['phb-2024'],
    },
  ]);
});

Given('the monster {string} exists in the campaign', function (this: DndWorld, name: string) {
  upsertMonster(this, name, {});
});

Given('a monster {string} exists in another campaign', function (this: DndWorld, name: string) {
  upsertMonster(this, name, {}, 'camp-other');
});

Given('the monster {string} has challenge rating {string}', function (this: DndWorld, name: string, cr: string) {
  upsertMonster(this, name, { challenge_rating: cr });
});

Given(
  'the monster {string} has armor class {int} and {int} hit points',
  function (this: DndWorld, name: string, ac: number, hp: number) {
    upsertMonster(this, name, { armor_class: ac, hit_points: hp });
  }
);

Given(
  'the monster {string} has Strength {int} and Dexterity {int}',
  function (this: DndWorld, name: string, str: number, dex: number) {
    upsertMonster(this, name, { abilities: { str, dex, con: 10, int: 10, wis: 10, cha: 10 } });
  }
);

Given(
  'the monster {string} has an action {string} and a reaction {string}',
  function (this: DndWorld, name: string, action: string, reaction: string) {
    upsertMonster(this, name, { actions: [entry(action)], reactions: [entry(reaction)] });
  }
);

Given(
  'the monster {string} has {int} legendary actions per round including {string}',
  function (this: DndWorld, name: string, perRound: number, action: string) {
    upsertMonster(this, name, {
      challenge_rating: '17',
      legendary_actions: { per_round: perRound, actions: [entry(action)] },
    });
  }
);

Given('the monster {string} has a lair action {string}', function (this: DndWorld, name: string, action: string) {
  upsertMonster(this, name, { lair_actions: [entry(action)] });
});

Given('an encounter {string} is being planned', function (this: DndWorld, name: string) {
  seedEncounter(this, name);
});

Given(
  'an encounter {string} has the monster {string} as a combatant',
  function (this: DndWorld, encounterName: string, monsterName: string) {
    const m = monster(this, monsterName);
    seedEncounter(this, encounterName, [
      {
        id: 'cmb-1',
        name: monsterName,
        type: 'enemy',
        initiative: 15,
        hit_points: m.hit_points,
        armor_class: m.armor_class,
        status: 'healthy',
        conditions: [],
        monster_id: m.id,
      },
    ]);
  }
);

Given('the Dungeon Master has added {string} to the encounter twice', async function (this: DndWorld, name: string) {
  await addToEncounter(this, name);
  await addToEncounter(this, name);
});

// ---------------------------------------------------------------------------
// Whens
// ---------------------------------------------------------------------------

When(
  'the Dungeon Master creates a monster {string} with challenge rating {string}, armor class {int} and {int} hit points',
  async function (this: DndWorld, name: string, cr: string, ac: number, hp: number) {
    const r = await renderMonsters(this);
    await click(r, 'New monster');
    await typeInto(await r.screen.findByLabelText('Name'), name);
    await typeInto(r.screen.getByLabelText('Challenge Rating'), cr);
    await typeInto(r.screen.getByLabelText('Armor Class'), String(ac));
    await typeInto(r.screen.getByLabelText('Hit Points'), String(hp));
    await click(r, 'Save');
  }
);

When('the Dungeon Master adds {string} to the encounter', async function (this: DndWorld, name: string) {
  await addToEncounter(this, name);
});

When('the Dungeon Master opens the combatant {string}', async function (this: DndWorld, name: string) {
  const r = await encounterPage(this);
  await waitForText(r, name);
  await click(r, new RegExp(`^${name}`));
});

When(
  'the Dungeon Master deals {int} damage to {string}',
  async function (this: DndWorld, amount: number, name: string) {
    const r = await encounterPage(this);
    await waitForText(r, name);
    const { within } = r.rtl;
    const row = within(combatantRow(r, name));
    await typeInto(row.getByLabelText('Damage'), String(amount));
    await r.rtl.act(async () => {
      r.rtl.fireEvent.click(row.getByRole('button', { name: 'Apply' }));
    });
  }
);

When('the Dungeon Master spends a legendary action for {string}', async function (this: DndWorld, name: string) {
  const r = await encounterPage(this);
  await waitForText(r, name);
  const row = r.rtl.within(combatantRow(r, name));
  await r.rtl.act(async () => {
    r.rtl.fireEvent.click(row.getByRole('button', { name: 'Spend legendary action' }));
  });
});

When('the turn passes to {string}', async function (this: DndWorld, name: string) {
  const r = await encounterPage(this);
  // The monster is the only combatant besides the lair, so one Next Turn lands on it
  // (or wraps round to it); keep going until it is the current turn.
  for (let i = 0; i < 3; i += 1) {
    await click(r, 'Next turn');
    const current = document.querySelector('[aria-current="true"]');
    if (current?.textContent?.includes(name)) return;
  }
  throw new Error(`The turn never passed to "${name}"`);
});

// ---------------------------------------------------------------------------
// Thens
// ---------------------------------------------------------------------------

Then('the monster list shows {string}', async function (this: DndWorld, name: string) {
  const r = this.renderRouteResult ?? (await renderMonsters(this));
  await waitForText(r, name);
});

Then('the monster list does not show {string}', async function (this: DndWorld, name: string) {
  const r = this.renderRouteResult ?? (await renderMonsters(this));
  await r.rtl.waitFor(() => {
    if (!document.body.textContent?.includes('Goblin')) throw new Error('monster list not ready');
  });
  if (document.body.textContent?.includes(name)) throw new Error(`"${name}" from another campaign is listed`);
});

Then('the stat block for {string} shows {string}', async function (this: DndWorld, name: string, text: string) {
  const r = await openStatBlock(this, name);
  await waitForText(r, text);
});

Then(
  'the stat block for {string} shows the {string} section with {string}',
  async function (this: DndWorld, name: string, heading: string, item: string) {
    const r = await openStatBlock(this, name);
    await r.rtl.waitFor(() => {
      const s = section(heading);
      if (!s) throw new Error(`No "${heading}" section`);
      if (!s.textContent?.includes(item)) throw new Error(`"${heading}" section lacks "${item}"`);
    });
  }
);

Then(
  'the stat block for {string} has no {string} section',
  async function (this: DndWorld, name: string, heading: string) {
    const r = await openStatBlock(this, name);
    await waitForText(r, name);
    if (section(heading)) throw new Error(`Unexpected "${heading}" section`);
  }
);

Then('the stat block shows {string}', async function (this: DndWorld, text: string) {
  await waitForText(await encounterPage(this), text);
});

Then(
  'the encounter has an enemy combatant {string} with {int} hit points and armor class {int}',
  async function (this: DndWorld, name: string, hp: number, ac: number) {
    const r = await encounterPage(this);
    await r.rtl.waitFor(() => {
      const c = encounterCombatants(this).find((x) => x.name === name);
      if (!c) throw new Error(`No stored combatant "${name}"`);
      if (c.type !== 'enemy' || c.hit_points !== hp || c.armor_class !== ac) {
        throw new Error(`Combatant "${name}" is ${JSON.stringify(c)}`);
      }
    });
  }
);

Then('that combatant is linked to the monster {string}', function (this: DndWorld, name: string) {
  const m = monster(this, name);
  if (!encounterCombatants(this).some((c) => c.monster_id === m.id)) {
    throw new Error(`No combatant has monster_id "${m.id}"`);
  }
});

Then(
  'the encounter has combatants {string} and {string}',
  async function (this: DndWorld, first: string, second: string) {
    const r = await encounterPage(this);
    await r.rtl.waitFor(() => {
      const names = encounterCombatants(this).map((c) => c.name);
      if (!names.includes(first) || !names.includes(second)) throw new Error(`Combatants are ${names.join(', ')}`);
    });
  }
);

Then('{string} has {int} hit points', async function (this: DndWorld, name: string, hp: number) {
  const r = await encounterPage(this);
  await r.rtl.waitFor(() => {
    const c = encounterCombatants(this).find((x) => x.name === name);
    if (c?.hit_points !== hp) throw new Error(`"${name}" has ${String(c?.hit_points)} hit points`);
  });
});

Then('the monster {string} still has {int} hit points', function (this: DndWorld, name: string, hp: number) {
  const actual = monster(this, name).hit_points;
  if (actual !== hp) throw new Error(`The stat block now says ${String(actual)} hit points`);
});

Then('{string} shows {string} legendary actions', async function (this: DndWorld, name: string, counter: string) {
  const r = await encounterPage(this);
  await r.rtl.waitFor(() => {
    if (!combatantRow(r, name).textContent?.includes(counter)) throw new Error(`"${name}" does not show ${counter}`);
  });
});

Then(
  'the initiative order has a {string} entry at {int}',
  async function (this: DndWorld, label: string, init: number) {
    const r = await encounterPage(this);
    await r.rtl.waitFor(() => {
      const row = combatantRow(r, label);
      if (!row.textContent?.includes(String(init))) throw new Error(`"${label}" is not at initiative ${init}`);
    });
  }
);

Then('the encounter shows {string}', async function (this: DndWorld, text: string) {
  await waitForText(await encounterPage(this), text);
});
