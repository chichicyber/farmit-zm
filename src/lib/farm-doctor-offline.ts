/**
 * Offline Farm Doctor: a built-in guide to common crop and livestock problems in Zambia.
 *
 * Used when every AI service is unavailable (quota spent, no network, misconfigured key),
 * so the farmer still gets practical first steps instead of an error. Matching is by
 * keywords in the farmer's description; it is a guide, not a diagnosis.
 */

type Condition = {
  name: string;
  /** Lower-case words or phrases; each one found in the question adds to the score. */
  keywords: string[];
  /** Words naming the crop or animal; a match here counts double. */
  subjects: string[];
  signs: string[];
  actions: string[];
  prevention: string[];
};

const CONDITIONS: Condition[] = [
  {
    name: 'Fall Armyworm',
    subjects: ['maize', 'corn', 'sorghum', 'mealie'],
    keywords: ['worm', 'caterpillar', 'holes', 'eaten', 'whorl', 'sawdust', 'frass', 'chewed', 'ragged', 'armyworm', 'larva'],
    signs: [
      'Ragged holes and "windows" in young leaves',
      'Wet sawdust-like droppings (frass) inside the funnel (whorl)',
      'Green-brown caterpillars with an upside-down "Y" on the head',
    ],
    actions: [
      'Scout 20 plants in a W pattern across the field; act if 1 in 5 plants is freshly damaged',
      'On small plots, pick caterpillars by hand, or put a pinch of dry sand, ash or soil into each whorl',
      'If damage is spreading, spray into the whorl early morning or late afternoon with a registered product (e.g. emamectin benzoate, chlorantraniliprole or spinetoram), following the label dose',
    ],
    prevention: [
      'Plant early with the first good rains and plant neighbouring fields at the same time',
      'Intercrop with beans or desmodium and keep fields weed-free',
      'Rotate the active ingredient between sprays so the pest does not build resistance',
    ],
  },
  {
    name: 'Maize Streak Virus',
    subjects: ['maize', 'corn'],
    keywords: ['streak', 'yellow lines', 'stripes', 'stunted', 'leafhopper', 'broken lines', 'virus'],
    signs: [
      'Thin broken yellow-white streaks running along the leaves',
      'Stunted plants with small or no cobs when infected young',
    ],
    actions: [
      'There is no cure: pull out and destroy badly infected young plants so they do not spread it',
      'Control leafhoppers on nearby grasses and volunteer maize',
    ],
    prevention: [
      'Use streak-resistant certified seed varieties',
      'Avoid very late planting next to older maize fields',
    ],
  },
  {
    name: 'Grey Leaf Spot / Leaf Blight (maize)',
    subjects: ['maize', 'corn'],
    keywords: ['spots', 'grey', 'gray', 'rectangular', 'lesions', 'blight', 'brown patches', 'cigar', 'drying leaves'],
    signs: [
      'Grey-brown rectangular spots between leaf veins (grey leaf spot)',
      'Long cigar-shaped grey-green to tan lesions (northern leaf blight)',
      'Lower leaves dry out first and the disease moves up the plant',
    ],
    actions: [
      'Remove and burn the worst-affected lower leaves',
      'If it reaches the ear leaf before tasselling, a fungicide (e.g. a strobilurin + triazole mix) can protect yield; follow the label',
    ],
    prevention: [
      'Rotate maize with legumes such as soya beans or groundnuts',
      'Bury or remove crop residue after harvest and use tolerant varieties',
    ],
  },
  {
    name: 'Nitrogen deficiency',
    subjects: ['maize', 'corn', 'crop', 'plants'],
    keywords: ['yellow', 'yellowing', 'pale', 'v-shape', 'v shape', 'lower leaves', 'tips', 'stunted', 'fertilizer', 'urea'],
    signs: [
      'Older (lower) leaves turn yellow first, in a V shape from the tip down the midrib',
      'Plants look pale and thin, with small cobs',
    ],
    actions: [
      'Top-dress with Urea or Ammonium Nitrate beside the plants when the soil is moist, about 4-6 weeks after germination',
      'Weed first so the fertilizer feeds the crop, not the weeds',
    ],
    prevention: [
      'Apply basal fertilizer (D-Compound) at planting and add manure or compost',
      'Rotate with legumes that add nitrogen to the soil',
    ],
  },
  {
    name: 'Tomato Early or Late Blight',
    subjects: ['tomato', 'tomatoes', 'potato', 'potatoes'],
    keywords: ['spots', 'rings', 'target', 'blight', 'brown', 'black', 'rotting', 'dark patches', 'leaves dying', 'mould', 'mold'],
    signs: [
      'Early blight: brown spots with target-like rings on older leaves',
      'Late blight: dark, water-soaked patches spreading fast in cool wet weather, white mould under leaves',
      'Fruit may develop dark, firm rotting areas',
    ],
    actions: [
      'Remove and burn infected leaves and fruit; do not compost them',
      'Spray a protective fungicide (e.g. mancozeb or a copper-based product) every 7-10 days in wet weather, following the label',
      'Water at the base in the morning, not over the leaves',
    ],
    prevention: [
      'Stake and prune plants so air moves through them',
      'Rotate away from tomatoes, potatoes and peppers for 2-3 seasons',
    ],
  },
  {
    name: 'Bacterial Wilt',
    subjects: ['tomato', 'tomatoes', 'potato', 'potatoes', 'pepper', 'eggplant', 'brinjal'],
    keywords: ['wilt', 'wilting', 'wilted', 'sudden', 'suddenly', 'stay green', 'collapse', 'droop', 'green wilt', 'dying'],
    signs: [
      'Whole plant wilts suddenly while leaves stay green, worst in the heat of the day',
      'Cut stem placed in clear water releases milky threads',
    ],
    actions: [
      'Uproot and burn wilted plants with the soil around the roots; there is no chemical cure',
      'Do not move soil or water from infected areas to clean ones',
    ],
    prevention: [
      'Rotate with maize or other grains for at least 3 seasons',
      'Use clean seedlings and resistant varieties; improve drainage',
    ],
  },
  {
    name: 'Aphids, whiteflies or other sap-sucking pests',
    subjects: ['cabbage', 'rape', 'vegetables', 'beans', 'tomato', 'okra', 'kale'],
    keywords: ['aphid', 'aphids', 'whitefly', 'small insects', 'curling', 'curled', 'sticky', 'honeydew', 'tiny', 'ants', 'mites'],
    signs: [
      'Clusters of tiny insects under leaves or on new shoots',
      'Curled, sticky or yellowing leaves, sometimes with black sooty mould',
    ],
    actions: [
      'Spray a mild soap solution or neem extract under the leaves, repeating every few days',
      'For heavy attacks use a registered insecticide, following the label and the pre-harvest interval',
    ],
    prevention: [
      'Check the undersides of leaves weekly and remove heavily infested leaves early',
      'Avoid too much nitrogen fertilizer, which feeds soft growth that aphids like',
    ],
  },
  {
    name: 'Cassava Mosaic Disease',
    subjects: ['cassava'],
    keywords: ['mosaic', 'mottled', 'twisted', 'yellow patches', 'deformed', 'distorted', 'curled'],
    signs: ['Yellow-green mottled, twisted and shrunken leaves', 'Stunted plants with small roots'],
    actions: [
      'Uproot and destroy infected plants early in the season',
      'Do not take cuttings from infected plants',
    ],
    prevention: ['Plant clean cuttings of tolerant varieties', 'Control whiteflies, which spread the virus'],
  },
  {
    name: 'Groundnut Rosette',
    subjects: ['groundnut', 'groundnuts', 'peanut', 'peanuts'],
    keywords: ['rosette', 'stunted', 'bushy', 'yellow', 'mottled', 'small leaves'],
    signs: ['Plants stunted and bushy with small, yellow or mottled leaves', 'Few or no pods'],
    actions: ['Pull out and destroy infected plants early', 'Control aphids, which spread the virus'],
    prevention: [
      'Plant early and at close, even spacing (thick stands discourage aphids)',
      'Use rosette-resistant varieties',
    ],
  },
  {
    name: 'East Coast Fever / tick-borne disease (corridor disease)',
    subjects: ['cattle', 'cow', 'cows', 'calf', 'calves', 'bull', 'ox', 'oxen'],
    keywords: ['ticks', 'tick', 'swollen', 'lymph', 'fever', 'breathing', 'not eating', 'weak', 'lying down', 'froth', 'cough'],
    signs: [
      'High fever, swollen glands below the ear and in front of the shoulder',
      'Fast or difficult breathing, frothing from the nose, loss of appetite',
      'Many ticks on the animal',
    ],
    actions: [
      'Call a veterinary officer urgently: early treatment (buparvaquone) can save the animal',
      'Isolate the sick animal and give water and shade',
      'Dip or spray all the herd against ticks now',
    ],
    prevention: [
      'Dip or spray weekly in the rainy season (every 2 weeks in the dry season)',
      'Ask the vet about ECF vaccination (infection-and-treatment method) for calves',
    ],
  },
  {
    name: 'Worms and internal parasites',
    subjects: ['goat', 'goats', 'sheep', 'cattle', 'cow', 'calf', 'pig', 'pigs'],
    keywords: ['thin', 'weight loss', 'diarrhoea', 'diarrhea', 'pale', 'bottle jaw', 'rough coat', 'worms', 'pot belly', 'anaemia', 'anemia', 'losing weight'],
    signs: [
      'Weight loss, rough coat, pot belly or diarrhoea',
      'Pale gums and inner eyelids; swelling under the jaw ("bottle jaw")',
    ],
    actions: [
      'Deworm with a registered dewormer (e.g. albendazole or levamisole) at the label dose for the animal\'s weight',
      'Give clean water, good feed and a mineral lick while it recovers',
    ],
    prevention: [
      'Deworm at the start and end of the rainy season',
      'Rotate grazing areas and avoid grazing on wet, low-lying ground early in the morning',
    ],
  },
  {
    name: 'Newcastle disease',
    subjects: ['chicken', 'chickens', 'poultry', 'birds', 'hens', 'broilers', 'layers', 'village chickens'],
    keywords: ['twisted neck', 'twisted necks', 'neck', 'necks', 'gasping', 'green diarrhoea', 'green diarrhea', 'dying', 'sudden death', 'paralysis', 'sneezing', 'coughing', 'drop in eggs', 'many died'],
    signs: [
      'Many birds sick or dying within days',
      'Gasping, coughing, green watery droppings',
      'Twisted necks, walking in circles or paralysis',
    ],
    actions: [
      'Separate sick birds immediately and report to the veterinary office',
      'Vaccinate all healthy birds that are not yet sick (e.g. I-2 or LaSota vaccine)',
      'Burn or bury dead birds deep; do not sell or eat sick birds',
    ],
    prevention: ['Vaccinate every 3 months', 'Quarantine new birds for 2 weeks before mixing them in'],
  },
  {
    name: 'Coccidiosis',
    subjects: ['chicken', 'chickens', 'poultry', 'chicks', 'broilers', 'birds'],
    keywords: ['bloody', 'blood', 'diarrhoea', 'diarrhea', 'droopy', 'ruffled', 'huddled', 'chicks dying', 'wet litter'],
    signs: ['Bloody or watery droppings', 'Droopy, huddled chicks with ruffled feathers'],
    actions: [
      'Treat the whole flock through drinking water with an anticoccidial (e.g. amprolium or toltrazuril), following the label',
      'Replace wet litter and keep feeders and drinkers clean',
    ],
    prevention: ['Keep litter dry and avoid crowding', 'Use feed with a coccidiostat for broilers'],
  },
  {
    name: 'African Swine Fever (notifiable)',
    subjects: ['pig', 'pigs', 'swine', 'piglets', 'sow'],
    keywords: ['red', 'purple', 'blotches', 'ears', 'fever', 'sudden death', 'dying', 'not eating', 'huddled'],
    signs: [
      'High fever, pigs huddle together and stop eating',
      'Red-purple blotches on ears, belly and legs',
      'Many sudden deaths',
    ],
    actions: [
      'Report to the veterinary office immediately: this is a notifiable disease with no cure or vaccine',
      'Do not move, sell or slaughter any pigs from the farm',
    ],
    prevention: [
      'Never feed kitchen waste (swill) containing pork to pigs',
      'Keep pigs penned and limit visitors; disinfect boots at the entrance',
    ],
  },
  {
    name: 'Mastitis',
    subjects: ['cow', 'cows', 'dairy', 'goat', 'goats', 'udder', 'milk'],
    keywords: ['udder', 'swollen', 'hard', 'hot', 'clots', 'blood in milk', 'watery milk', 'teat', 'milk'],
    signs: ['Hot, swollen or hard udder quarter', 'Clots, flakes, blood or watery milk'],
    actions: [
      'Milk the affected quarter out completely several times a day and discard that milk',
      'Ask a vet about intramammary antibiotic tubes, and observe the milk withdrawal period',
    ],
    prevention: ['Wash and dry teats before milking and dip them after', 'Keep sleeping areas clean and dry'],
  },
  {
    name: 'Foot rot',
    subjects: ['goat', 'goats', 'sheep', 'cattle', 'cow'],
    keywords: ['lame', 'limping', 'limp', 'hoof', 'foot', 'smell', 'swollen foot', 'walking'],
    signs: ['Limping, swelling between the claws', 'Foul smell from the hoof'],
    actions: [
      'Clean and trim the hoof, then use a footbath of zinc sulphate or copper sulphate',
      'Keep the animal on dry ground; a vet may give an antibiotic injection for severe cases',
    ],
    prevention: ['Trim hooves regularly and avoid muddy pens', 'Use a footbath regularly in the rainy season'],
  },
];

/** Whole words only, so "ox" does not match "box" and "red" does not match "covered". */
function mentions(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, (char) => `\\${char}`);
  return new RegExp(`\\b${escaped}\\b`).test(text);
}

function score(condition: Condition, text: string): number {
  const symptoms = condition.keywords.filter((k) => mentions(text, k)).length;
  // A crop or animal name alone is not enough: at least one symptom must match
  if (symptoms === 0) return 0;
  const subjects = condition.subjects.filter((s) => mentions(text, s)).length;
  return symptoms + subjects * 2;
}

function list(items: string[]): string {
  return items.map((item) => `* ${item}`).join('\n');
}

/** Builds a Markdown answer from the best matches in the built-in guide. */
export function offlineDiagnosis(question: string): string {
  const text = question.toLowerCase();
  const matches = CONDITIONS.map((condition) => ({ condition, score: score(condition, text) }))
    .filter((m, _, all) => m.score > 0 && m.score >= Math.max(...all.map((x) => x.score)) * 0.75)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  const intro =
    '> **Offline guide.** The AI Farm Doctor is unavailable right now, so this answer comes from ' +
    "Farmit's built-in guide to common problems. Confirm with your local agricultural extension " +
    'officer or veterinary officer before using any chemical or medicine.';

  if (matches.length === 0) {
    return [
      intro,
      '### No close match in the offline guide',
      'Add more detail and try again: the crop or animal, which part is affected, and what you see ' +
        '(for example "maize leaves have holes and sawdust in the funnel" or "chickens have twisted necks and green droppings").',
      '### General first steps',
      list([
        'Separate sick animals from the herd or flock, and give clean water and shade',
        'Remove and burn badly affected plants or leaves so problems do not spread',
        'Take a clear photo and the affected sample to your nearest extension or veterinary officer',
      ]),
    ].join('\n\n');
  }

  const sections = matches.map(({ condition }, index) =>
    [
      `### ${index === 0 ? 'Most likely' : 'Also possible'}: ${condition.name}`,
      '**Signs to check**',
      list(condition.signs),
      '**What to do now**',
      list(condition.actions),
      '**Prevent it next time**',
      list(condition.prevention),
    ].join('\n\n')
  );

  return [intro, ...sections].join('\n\n');
}
