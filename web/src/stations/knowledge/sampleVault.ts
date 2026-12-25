import type { Note, NoteSection, Origin, Vault } from './vault';

/**
 * Made-up notes about a workshop that does not exist, so the map has something to show before the hub
 * can be read. Nobody wrote these notes and nothing here was measured. The same vault comes out every
 * time: the numbers come from a fixed seed. It is always shown under SAMPLE.
 */

const TODAY = '2026-12-01';
const TOTAL = 2000;
const LOOSE = 37;

/** Topic, what it is, and its parts: name | name of the logs under it | one sentence. */
const TOPICS: readonly (readonly [string, string, readonly string[]])[] = [
  [
    'Kiln',
    'The test kiln turns clay into stoneware. Most trouble comes from cooling too fast.',
    [
      'Firing schedule|Firing log|Hold the kiln for 20 minutes at the top before it cools.',
      'Glaze recipes|Glaze test|A glaze with more silica runs less and needs a hotter firing.',
      'Cone readings|Cone test|Cone 6 bends at the same heat work on every shelf except the lowest.',
      'Clay bodies|Clay batch|The grey clay body shrinks 12 percent from wet to fired.',
      'Shelf wash|Shelf note|Two thin coats of shelf wash stop glaze drips from sticking.',
      'Cracks and faults|Fault card|S-shaped cracks start in the base, before the firing.',
      'Cooling curve|Cooling log|Below 600 degrees the cooling may go twice as fast.',
    ],
  ],
  [
    'Loom',
    'The floor loom has eight shafts. A warp takes a day to dress and an hour to spoil.',
    [
      'Warp counts|Warp plan|Count the warp twice before the first thread is cut.',
      'Weave drafts|Draft card|A twill draft needs four shafts and an even beat.',
      'Tension|Tension log|Uneven tension shows first at the left edge of the cloth.',
      'Yarn stock|Yarn card|Wool from the grey cone felts when it is washed warm.',
      'Selvedges|Edge sample|A floating selvedge keeps the edge straight in a twill.',
      'Finishing|Wash test|Wash the cloth once before it is measured.',
      'Shuttle care|Shuttle note|Wax the shuttle when it starts to drag.',
      'Pattern library|Pattern|Every pattern is kept with a photo and its draft.',
    ],
  ],
  [
    'Beehive',
    'Three example hives stand behind the shed. The log follows weight, brood and weather.',
    [
      'Hive weight|Weight log|A hive that loses 400 grams a day in autumn needs feed.',
      'Brood checks|Brood check|A brood check takes less than ten minutes on a warm day.',
      'Wax|Wax batch|Filter wax twice when it is meant for polish.',
      'Honey harvest|Jar batch|Honey under 18 percent water keeps for years.',
      'Mite counts|Mite count|Three mites on a hundred bees is the point to act.',
      'Forage calendar|Bloom note|Lime trees give the largest flow in the calendar.',
      'Winter feed|Feed log|Winter feed goes in before the first week of frost.',
    ],
  ],
  [
    'Clockwork',
    'Repairs of old wall clocks, with a drawing and a rate log for each movement.',
    [
      'Escapements|Escapement|A worn pallet makes the beat uneven before the clock stops.',
      'Rate log|Rate reading|A clock that gains ten seconds a day needs a longer pendulum.',
      'Oils|Oil test|Use the thin oil on the train and never on the pallets.',
      'Mainsprings|Spring card|A tired mainspring loses power on the sixth day.',
      'Gear cutting|Wheel blank|Cut a wheel one tooth at a time and check the last gap.',
      'Bushings|Bushing job|A bushing that is too tight stops the train when it warms up.',
      'Cases and dials|Dial note|Clean a painted dial with a dry brush only.',
    ],
  ],
  [
    'Bookbinding',
    'Folding, sewing and casing small books. Glue and grain decide how a book opens.',
    [
      'Paper grain|Paper test|The grain runs from head to tail, or the book will not lie flat.',
      'Sewing patterns|Sewing card|A link stitch needs no tapes for a book under 200 pages.',
      'Glues|Glue test|Wheat paste gives more time than white glue and can be undone.',
      'Boards|Board cut|Leave a joint of three board thicknesses at the spine.',
      'Cover cloth|Cloth sample|Line thin cloth with paper so the glue does not come through.',
      'Endpapers|Endpaper|Endpapers take the strain of the first opening.',
      'Press times|Press log|A cased book stays in the press for one night.',
    ],
  ],
  [
    'Glasshouse',
    'A small glasshouse with four benches. Water and vents matter more than heat.',
    [
      'Seed trays|Tray|Seed trays want light within a day of the first green.',
      'Bench moisture|Moisture log|Water the benches in the morning, never at night.',
      'Vents|Vent log|The vents open at 24 degrees and close at 19.',
      'Soil mixes|Soil mix|One part sand in four keeps the soil mix open.',
      'Grafts|Graft|A graft needs a week of shade under a cover.',
      'Pests|Pest note|Yellow cards show whitefly a week before the leaves do.',
      'Harvest log|Harvest|The harvest log counts plants, not weight.',
      'Shade cloth|Shade test|A shade cloth of 40 percent is enough for the south side.',
    ],
  ],
  [
    'Dyeing',
    'Plant dyes on wool and linen. Each vat has a card with its weight, heat and time.',
    [
      'Mordants|Mordant test|Alum at 12 percent of the wool weight gives an even colour.',
      'Indigo vat|Vat log|The indigo vat is ready when the surface turns to copper.',
      'Madder|Madder bath|Keep madder under 70 degrees or the red turns brown.',
      'Weld|Weld bath|Weld gives a clear yellow when chalk is added.',
      'Light tests|Light strip|A light test hangs in the south window for six weeks.',
      'Water|Water test|Hard water dulls the red and helps the yellow.',
      'Recipe cards|Recipe card|A recipe card without a weight is not a recipe.',
    ],
  ],
  [
    'Boatyard',
    'A clinker dinghy on the stocks. The log keeps lines, planks and leaks.',
    [
      'Lines plan|Offsets|The offsets are measured to the outside of the plank.',
      'Planking|Plank|Every plank gets a pattern in thin ply first.',
      'Steam bending|Steam run|Steam oak for one hour for each 25 millimetres.',
      'Rivets|Rivet row|A rivet is tight when the rove leaves a ring in the wood.',
      'Caulking|Seam|Caulking goes in dry and swells with the first launch.',
      'Oars|Oar|An oar is as long as the boat is wide, twice over, and a hand more.',
      'Paint|Paint test|Thin the first coat of paint so it soaks in.',
      'Moisture in wood|Meter reading|Wood for planks is ready at 16 percent moisture.',
    ],
  ],
  [
    'Bakery',
    'One deck oven and a long shelf of bread trials. Time does more than yeast.',
    [
      'Starter|Starter feed|Feed the starter at the same hour, twice a day.',
      'Oven heat|Oven log|The back left corner of the oven is 15 degrees hotter.',
      'Flour|Flour test|Flour with 12 percent protein holds a long rise.',
      'Rye breads|Rye loaf|Rye bread is cut the day after, not before.',
      'Shaping|Shaping trial|A tight skin on the loaf gives a clean cut.',
      'Salt|Salt trial|Salt at 2 percent of the flour weight slows the rise a little.',
      'Rise times|Rise log|A cold rise of 14 hours gives the best crust.',
    ],
  ],
  [
    'Lenses',
    'Grinding small lenses and mirrors by hand, tested with a lamp and a knife edge.',
    [
      'Grinding grit|Grit run|Wash everything before the next grit, also the apron.',
      'Polishing pitch|Pitch test|Pitch that takes a thumbnail in ten seconds is soft enough.',
      'Knife-edge tests|Edge test|A turned edge shows as a bright line on one side.',
      'Coatings|Coating note|A coating scratches less after a day in the dry box.',
      'Focal lengths|Focal check|Measure the focal length three times and keep the middle one.',
      'Mounts|Mount fit|A mount must hold the lens without pressing it.',
    ],
  ],
];

/** Day, words, topic, parts it rests on, reason. A number at the end points at the one that replaced it. */
const DECISIONS: readonly (readonly [
  string,
  string,
  string,
  readonly string[],
  string,
  number?,
])[] = [
  [
    '2025-01-14',
    'Feed the starter once a day',
    'Bakery',
    ['Starter', 'Rise times'],
    'Once a day is less work and the loaves rose.',
    4,
  ],
  [
    '2025-02-20',
    'One card for each vat',
    'Dyeing',
    ['Recipe cards', 'Indigo vat'],
    'Two vats on one card were mixed up twice.',
  ],
  [
    '2025-04-03',
    'Wheat paste for all covers',
    'Bookbinding',
    ['Glues', 'Cover cloth'],
    'Paste can be undone and gives time to place the cloth.',
    10,
  ],
  [
    '2025-05-22',
    'Keep the grey clay body',
    'Kiln',
    ['Clay bodies', 'Cracks and faults'],
    'It shrinks more, and it cracks less than the white one.',
  ],
  [
    '2025-07-08',
    'Feed the starter twice a day',
    'Bakery',
    ['Starter', 'Flour'],
    'Once a day made the bread sour in warm weeks.',
  ],
  [
    '2025-08-19',
    'Count mites every second week',
    'Beehive',
    ['Mite counts', 'Brood checks'],
    'A monthly count found the problem too late.',
  ],
  [
    '2025-10-02',
    'Oil the train only',
    'Clockwork',
    ['Oils', 'Escapements'],
    'Oil on the pallets caught dust and stopped two clocks.',
  ],
  [
    '2025-11-11',
    'Vents open at 24 degrees',
    'Glasshouse',
    ['Vents', 'Bench moisture'],
    'At 27 the seedlings at the top bench were lost.',
  ],
  [
    '2026-01-27',
    'Copper rivets, no screws',
    'Boatyard',
    ['Rivets', 'Planking'],
    'A rivet can be taken out without harm to the plank.',
  ],
  [
    '2026-03-05',
    'Longer hold at the top',
    'Kiln',
    ['Firing schedule', 'Glaze recipes'],
    'Ten more minutes made the glaze even on all shelves.',
  ],
  [
    '2026-04-16',
    'White glue for cloth, paste for paper',
    'Bookbinding',
    ['Glues', 'Press times'],
    'Paste came through thin cloth and left marks.',
  ],
  [
    '2026-06-09',
    'Wash cloth before measuring',
    'Loom',
    ['Finishing', 'Warp counts'],
    'Two scarves came out short after the first wash.',
  ],
  [
    '2026-07-21',
    'Three focal readings, keep the middle',
    'Lenses',
    ['Focal lengths', 'Knife-edge tests'],
    'One reading was off by a tenth more than once.',
  ],
  [
    '2026-09-10',
    'Alum at 12 percent',
    'Dyeing',
    ['Mordants', 'Water'],
    'More alum did not change the colour and made the wool sticky.',
  ],
  [
    '2026-10-13',
    'Feed hives before the first frost',
    'Beehive',
    ['Winter feed', 'Hive weight'],
    'Late feed stayed in the feeder.',
  ],
  [
    '2026-11-18',
    'Cold rise of 14 hours',
    'Bakery',
    ['Rise times', 'Oven heat'],
    'The crust was better in nine of ten trials.',
  ],
];

const LOOSE_NOTES: readonly (readonly [string, string])[] = [
  ['Lamp for the mirror test', 'A small lamp for the knife-edge tests. Not filed yet.'],
  [
    'Copper roves, two sizes',
    'Two sizes of roves for the rivets. Nobody wrote down which one fits.',
  ],
  ['Lime wash for the wall', 'Something about lime for the glasshouse wall. No source.'],
  ['Red thread that did not fade', 'A red thread, perhaps from the madder bath.'],
  ['Spring from the blue clock', 'A mainspring in a paper bag, without a card.'],
  ['Flour from the second mill', 'A bag of flour to try. The date is missing.'],
  ['Wax for the shuttle', 'Wax that could be used for shuttle care.'],
];

const RESULTS = [
  'came out as expected',
  'was a little better than the one before',
  'showed no change',
  'was worse, and the cause was not found',
  'should be done again with one change at a time',
];

function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const two = (value: number) => String(value).padStart(2, '0');

function dayBefore(days: number): string {
  return new Date(Date.parse(TODAY) - Math.round(days) * 86_400_000).toISOString().slice(0, 10);
}

function build(): Note[] {
  const random = randomFrom(20261);
  const between = (low: number, high: number) => low + random() * (high - low);
  const notes: Note[] = [];
  const origin = (): Origin => (random() < 0.82 ? 'Trilium' : 'Savant');
  const add = (note: Note) => notes.push(note);

  const parts = TOPICS.flatMap(([topic, , rows]) =>
    rows.map((row) => {
      const [name, log, text] = row.split('|') as [string, string, string];
      return {
        id: slug(`${topic}-${name}`),
        topic,
        name,
        log,
        text,
        weight: 0.35 + random() ** 2 * 2.1,
        // One part in seven was left alone for more than a year: the patches the stale finder should find.
        age: random() < 0.15 ? between(390, 640) : between(8, 230),
        logs: [] as string[],
      };
    }),
  );
  const partId = (topic: string, name: string) =>
    parts.find((part) => part.topic === topic && part.name === name)!.id;

  const leaves = TOTAL - LOOSE - DECISIONS.length - TOPICS.length - parts.length;
  const weights = parts.reduce((sum, part) => sum + part.weight, 0);
  let given = 0;
  let share = 0;
  for (const part of parts) {
    share += (part.weight / weights) * leaves;
    const count = Math.round(share) - given;
    given += count;
    for (let n = 1; n <= count; n += 1) part.logs.push(`${part.id}-${two(n)}`);
  }

  const topicId = (topic: string) => `topic-${slug(topic)}`;
  TOPICS.forEach(([topic, text], index) => {
    const mine = parts.filter((part) => part.topic === topic);
    const count = mine.reduce((sum, part) => sum + part.logs.length, 0);
    add({
      id: topicId(topic),
      title: topic,
      topic,
      kind: 'project',
      origin: 'Trilium',
      checked: dayBefore(between(2, 40)),
      sections: [
        { heading: 'What it is', text },
        {
          heading: 'What is kept here',
          text: `${mine.length} parts and ${count} logs, all made up for this sample.`,
        },
        {
          heading: 'Read next',
          text: `Start with ${mine[0]!.name.toLowerCase()}, then ${mine[1]!.name.toLowerCase()}.`,
        },
      ],
      links: [...mine.map((part) => part.id), topicId(TOPICS[(index + 1) % TOPICS.length]![0])],
    });
  });

  for (const part of parts) {
    const other = parts[Math.floor(random() * parts.length)]!;
    const beside = parts.filter((item) => item.topic === part.topic && item !== part);
    add({
      id: part.id,
      title: part.name,
      topic: part.topic,
      kind: 'note',
      origin: origin(),
      checked: dayBefore(part.age),
      sections: [
        { heading: 'Summary', text: part.text },
        {
          heading: 'Evidence',
          text: `${part.logs.length} entries named ${part.log} stand behind this.`,
        },
        {
          heading: 'Open question',
          text: `Does this still hold when ${beside[0]!.name.toLowerCase()} changes?`,
        },
      ],
      links: [
        beside[Math.floor(random() * beside.length)]!.id,
        ...(random() < 0.55 ? [other.id] : []),
      ],
    });
    part.logs.forEach((id, index) => {
      const links = [part.id];
      if (index && random() < 0.34) links.push(part.logs[index - 1]!);
      if (random() < 0.07) {
        const far = parts[Math.floor(random() * parts.length)]!;
        links.push(far.logs[Math.floor(random() * far.logs.length)] ?? far.id);
      }
      const age = part.age + between(-6, 110);
      add({
        id,
        title: `${part.log} ${two(index + 1)}`,
        topic: part.topic,
        kind: 'note',
        origin: origin(),
        checked: random() < 0.02 ? null : dayBefore(Math.max(1, age)),
        sections: [
          {
            heading: 'Entry',
            text: `${part.log} ${two(index + 1)} ${RESULTS[Math.floor(random() * RESULTS.length)]}. Made up for this sample.`,
          },
        ],
        links,
      });
    });
  }

  const decisionId = (index: number) => `decision-${slug(DECISIONS[index]![1])}`;
  DECISIONS.forEach(([decided, title, topic, rests, reason, replaced], index) => {
    const sections: NoteSection[] = [
      { heading: 'Why', text: reason },
      { heading: 'Rests on', text: `${rests.join(' and ')}.` },
    ];
    add({
      id: decisionId(index),
      title,
      topic,
      kind: 'decision',
      origin: index % 3 ? 'Trilium' : 'Savant',
      checked: index < 6 && index % 2 ? dayBefore(between(370, 420)) : dayBefore(between(5, 120)),
      sections,
      links: [
        ...rests.map((name) => partId(topic, name)),
        ...(replaced === undefined ? [] : [decisionId(replaced)]),
      ],
      decided,
      ...(replaced === undefined ? {} : { replacedBy: decisionId(replaced) }),
    });
  });

  for (let n = 0; n < LOOSE; n += 1) {
    const [title, text] = LOOSE_NOTES[n] ?? [
      `Loose page ${two(n - LOOSE_NOTES.length + 1)}`,
      'A page without a place. Made-up text.',
    ];
    add({
      id: `loose-${two(n + 1)}`,
      title,
      topic: null,
      kind: 'note',
      origin: origin(),
      checked: n % 9 === 4 ? null : dayBefore(between(30, 520)),
      sections: [{ heading: 'Entry', text }],
      links: [],
    });
  }
  return notes;
}

export const SAMPLE_VAULT: Vault = {
  id: 'sample-workshop',
  name: 'Sample workshop',
  source: { state: 'sample', asOf: null },
  today: TODAY,
  notes: build(),
  start: 'kiln-glaze-recipes',
  opensAtStart: true,
  tries: ['glaze', 'moisture', 'wax'],
};

// ---- The small example behind the workspace gate ----

const ESTUARY: readonly (readonly [
  short: string,
  links: readonly number[],
  title?: string,
  kind?: Note['kind'],
])[] = [
  ['Keep one note per site', [11, 13], undefined, 'decision'],
  ['Estuary', [2, 3, 5, 10, 12]],
  ['Field data', [3, 13, 20], 'Estuary field data'],
  ['Sediment budget', [4, 8, 14], 'Sediment budget notes'],
  ['Method', [17]],
  ['Tidal gauge', [18]],
  ['Soil', [15, 16]],
  ['Lab report', [15, 16, 17]],
  ['Open questions', [12]],
  ['Cap the graph at 30 nodes', [21], undefined, 'decision'],
  ['Coast', [12]],
  ['Estuary sensor log', [2, 5], undefined, 'project'],
  ['Coastal estuary study', [3], undefined, 'project'],
  ['Sample site', [14]],
  ['Core sample', [15]],
  ['Grain size', []],
  ['Organic matter', []],
  ['Lab method', []],
  ['Tide table', []],
  ['Weather log', [20]],
  ['Field notes', []],
  ['Data dictionary', [2]],
];

const OUTLINE = ['Summary', 'Field data', 'Sediment budget', 'Method', 'Open questions', 'Links'];
const estuaryId = (index: number) => `node-${slug(ESTUARY[index]![0])}`;

export const ESTUARY_VAULT: Vault = {
  id: 'example-estuary',
  name: 'Example estuary',
  source: { state: 'sample', asOf: null },
  today: TODAY,
  start: 'node-sediment-budget',
  tries: ['estuary', 'soil'],
  notes: ESTUARY.map(([short, links, title = short, kind = 'note'], index) => ({
    id: estuaryId(index),
    title,
    short,
    topic: 'Estuary',
    kind,
    origin: 'Savant',
    checked: dayBefore(20 + ((index * 53) % 420)),
    sections:
      short === 'Sediment budget'
        ? OUTLINE.map((heading) => ({
            heading,
            text: `Example section: ${heading}. Fixture content for layout only.`,
          }))
        : [{ heading: 'Entry', text: `Example note: ${title}. Fixture content for layout only.` }],
    links: links.map(estuaryId),
    ...(kind === 'decision' ? { decided: index ? '2026-06-02' : '2026-03-17' } : {}),
  })),
};
