import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buyEdition, validIsbn13, toIsbn10, parseCatalog, parseBuyPins, pinnedBuy } from '../scripts/catalog.mjs';
import { readOverlay, parseBooks, FICTION_TOPICS } from '../scripts/books.mjs';
import { verifiedAsin } from '../scripts/buy.mjs';
import { applySite, parseSiteBooks, parseSubjects, parseEditorial } from '../scripts/site-data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Works with no 978- English print edition in the catalog, so their buy link is a search.
// A change here is a catalog change: review it, don't just update the list.
const KNOWN_SEARCH = {
  'democracy-in-america': 'no-english-print-isbn',
  // No edition's own title matches; its button is the buy-exceptions successor row (Strategy, #309).
  'decisive-wars-of-history-hart': 'no-edition-with-this-title',
  // No edition's own title (OL editions dump, data/catalog/edition-titles.tsv) matches the work's title.
  // The Nov 8 2026 book intake: new search-only works with no 978- English print edition in the 2026-10-31 OL dump.
  'every-product-manager-s-first-90-days-franck': 'only-979-isbn',
  'messy-jobs-garicano': 'only-979-isbn',
  'broken-money-alden': 'only-979-isbn',
  'shape-up-singer': 'no-english-print-isbn',
  // Recent-gap sweep (Theo, Nov 15): OL has no 978- English print edition yet; search until a pin is sourced.
  'book-of-lives-atwood': 'only-979-isbn',
  'john-lewis-greenberg': 'no-english-print-isbn',
  'short-nights-of-the-shadow-catcher-egan': 'no-english-print-isbn',
  // Wide net W1 (Theo, Nov 21): OL's one edition has no ISBN.
  'ottoman-age-of-exploration-casale': 'no-english-print-isbn',
  // Wide net W3d (Theo, Nov 22): no 978- English print edition in OL yet.
  'america-duhamel': 'no-english-print-isbn',
  'and-tyler-too-seager': 'no-english-print-isbn',
  'coming-of-age-beauvoir': 'no-english-print-isbn',
  'diary-of-dudley-ryder-1715-1716-ryder': 'no-english-print-isbn',
  'dicing-with-death-senn': 'no-english-print-isbn',
  'estates-hanley': 'no-english-print-isbn',
  'florentine-art-under-fire-hartt': 'no-english-print-isbn',
  'foundations-of-economic-analysis-samuelson': 'no-english-print-isbn',
  'global-cold-war-westad': 'no-english-print-isbn',
  'our-foreign-affairs-mowrer': 'no-english-print-isbn',
  'reality-of-god-and-the-problem-of-evil-davies': 'no-english-print-isbn',
  'shadow-of-blooming-grove-russell': 'no-english-print-isbn',
  'world-apart-grudzinski': 'no-english-print-isbn',
  // Wide net W3c (Theo, Nov 21): no 978- English print edition in OL yet.
  'aesthetics-beardsley': 'no-english-print-isbn',
  'african-scenery-and-animals-daniell': 'no-english-print-isbn',
  'age-of-reform-hofstadter': 'no-edition-with-this-title',
  'berger-on-drawing-berger': 'no-english-print-isbn',
  'book-of-spiders-bristowe': 'no-english-print-isbn',
  'campi-phlegraei-hamilton': 'no-english-print-isbn',
  'chinggis-khan-biran': 'no-english-print-isbn',
  'condizioni-politiche-e-amministrative-della-sicilia-franchetti': 'no-english-print-isbn',
  'curtains-tynan': 'no-english-print-isbn',
  'cyprus-1957-1963-markides': 'no-english-print-isbn',
  'david-hockney-by-david-hockney-hockney': 'no-english-print-isbn',
  'dawn-and-twilight-of-zoroastrianism-zaehner': 'no-english-print-isbn',
  'desert-of-death-docherty': 'no-english-print-isbn',
  'ecology-of-oil-santiago': 'no-english-print-isbn',
  'far-enemy-gerges': 'no-english-print-isbn',
  'french-wars-of-religion-1562-1629-holt': 'no-english-print-isbn',
  'h2o-ball': 'no-edition-with-this-title',
  'historical-relation-of-the-island-ceylon-knox': 'no-english-print-isbn',
  'history-of-crises-under-the-national-banking-system-sprague': 'no-english-print-isbn',
  'history-of-european-liberalism-ruggiero': 'no-english-print-isbn',
  'laughing-diplomat-vare': 'no-english-print-isbn',
  'letter-on-corpulence-addressed-to-the-public-banting': 'no-english-print-isbn',
  'letters-of-mozart-and-his-family-mozart': 'no-english-print-isbn',
  'ludwig-wittgenstein-kanterian': 'no-english-print-isbn',
  'nationalism-kedourie': 'no-english-print-isbn',
  'night-to-remember-lord': 'no-english-print-isbn',
  'nudity-barcan': 'no-english-print-isbn',
  'paris-montpellier-ladurie': 'no-english-print-isbn',
  'pendulum-of-war-barr': 'no-english-print-isbn',
  'playground-of-the-far-east-weston': 'no-english-print-isbn',
  'power-of-the-purse-ferguson': 'no-english-print-isbn',
  'riddle-of-the-tsangpo-gorges-ward': 'no-english-print-isbn',
  'road-to-survival-vogt': 'no-english-print-isbn',
  'song-of-america-mardikian': 'no-english-print-isbn',
  'stonehenge-richards': 'no-english-print-isbn',
  'sublime-monk': 'no-english-print-isbn',
  'swasarnt-nerf-s-gay-guides-for-1949-hagius': 'no-english-print-isbn',
  'te-pito-te-henua-thomson': 'no-english-print-isbn',
  'time-stood-still-portheim': 'no-english-print-isbn',
  'tormented-hope-dillon': 'no-english-print-isbn',
  'treatise-on-the-difference-between-temporal-and-eternal-nieremberg': 'no-english-print-isbn',
  'wealth-and-income-of-the-people-of-the-king': 'no-english-print-isbn',
  // Wide net W3b (Theo, Nov 21): no 978- English print edition in OL yet.
  'becoming-obama': 'no-english-print-isbn',
  'blair-years-campbell': 'no-english-print-isbn',
  'case-against-the-nazi-war-criminals-jackson': 'no-english-print-isbn',
  'century-of-the-detective-thorwald': 'no-english-print-isbn',
  'concise-history-of-modern-india-metcalf': 'no-english-print-isbn',
  'dark-side-of-democracy-mann': 'no-english-print-isbn',
  'denial-of-empire-perkins': 'no-english-print-isbn',
  'digital-cash-brunton': 'no-english-print-isbn',
  'digital-decisioning-taylor': 'only-979-isbn',
  'existential-psychotherapy-yalom': 'no-edition-with-this-title',
  'farthest-north-nansen': 'no-english-print-isbn',
  'feudal-society-bloch': 'no-english-print-isbn',
  'history-of-england-from-the-accession-of-james-macaulay': 'no-english-print-isbn',
  'history-of-indian-cricket-docker': 'no-english-print-isbn',
  'how-does-government-listen-to-scientists-craig': 'no-english-print-isbn',
  'icelandic-culture-nordal': 'no-english-print-isbn',
  'in-europe-mak': 'no-english-print-isbn',
  'inner-life-of-syria-palestine-and-the-holy-burton': 'no-english-print-isbn',
  'inquiry-into-the-causes-and-effects-of-the-jenner': 'no-english-print-isbn',
  'la-sicilia-e-gli-alleati-patti': 'no-english-print-isbn',
  'leonardo-da-vinci-clark': 'no-english-print-isbn',
  'leonardo-da-vinci-villata': 'no-english-print-isbn',
  'less-than-human-smith': 'no-english-print-isbn',
  'life-of-andrew-jackson-parton': 'no-english-print-isbn',
  'man-on-his-nature-sherrington': 'no-english-print-isbn',
  'mrs-duberly-s-war-duberly': 'no-english-print-isbn',
  'murderers-anslinger': 'no-english-print-isbn',
  'my-country-and-my-people-yutang': 'no-english-print-isbn',
  'nature-of-money-ingham': 'no-english-print-isbn',
  'near-east-beaton': 'no-english-print-isbn',
  'new-england-mind-miller': 'no-english-print-isbn',
  'no-man-alone-penfield': 'no-edition-with-this-title',
  'not-by-bread-alone-stefansson': 'no-english-print-isbn',
  'on-adam-smith-s-wealth-of-nations-fleischacker': 'no-english-print-isbn',
  'outlines-of-the-life-of-shakespeare-phillipps': 'no-english-print-isbn',
  'pakistan-sayeed': 'no-english-print-isbn',
  'past-and-future-of-america-s-economy-atkinson': 'no-english-print-isbn',
  'political-writings-and-speeches-pearse': 'no-english-print-isbn',
  'private-memoirs-of-the-court-of-napoleon-roquefort': 'no-english-print-isbn',
  'question-of-technique-lanyado': 'no-english-print-isbn',
  'real-and-the-unreal-davidson': 'no-english-print-isbn',
  'regulating-aversion-brown': 'no-english-print-isbn',
  'sex-and-society-in-sweden-linner': 'no-english-print-isbn',
  'sketches-of-persia-malcolm': 'no-english-print-isbn',
  'speeches-from-the-dock-or-protests-of-irish-sullivan': 'no-english-print-isbn',
  'statistics-of-deadly-quarrels-richardson': 'no-english-print-isbn',
  'story-of-ceylon-ludowyk': 'no-english-print-isbn',
  'they-knew-lincoln-washington': 'no-english-print-isbn',
  'travels-through-arabia-and-other-countries-in-the-niebuhr': 'no-english-print-isbn',
  'turbulent-years-bernstein': 'no-english-print-isbn',
  'understanding-japanese-society-hendry': 'no-english-print-isbn',
  'understanding-philosophy-of-science-ladyman': 'no-english-print-isbn',
  'us-foreign-policy-lippmann': 'no-english-print-isbn',
  'week-with-gandhi-fischer': 'no-english-print-isbn',
  'white-spider-harrer': 'no-english-print-isbn',
  'with-napoleon-in-russia-vincence': 'no-english-print-isbn',
  'world-in-trance-schwarzschild': 'no-english-print-isbn',
  // Wide net W3a (Theo, Nov 21): no 978- English print edition in OL yet.
  'abraham-lincoln-hay': 'no-english-print-isbn',
  'administrative-process-landis': 'no-english-print-isbn',
  'appeal-from-the-new-to-the-old-whigs-burke': 'no-english-print-isbn',
  'art-bell': 'no-english-print-isbn',
  'arts-and-man-stites': 'no-english-print-isbn',
  'assignment-to-catastrophe-spears': 'no-english-print-isbn',
  'at-risk-blaikie': 'no-english-print-isbn',
  'behind-the-shield-niederhoffer': 'no-english-print-isbn',
  'being-and-time-heidegger': 'no-english-print-isbn',
  'bird-in-the-bush-moss': 'no-english-print-isbn',
  'bits-and-pieces-goldberg': 'only-979-isbn',
  'book-of-the-courtier-castiglione': 'no-english-print-isbn',
  'chips-channon': 'no-english-print-isbn',
  'condition-of-england-masterman': 'no-english-print-isbn',
  'constantinople-amicis': 'no-english-print-isbn',
  'critique-of-pure-reason-kant': 'no-english-print-isbn',
  'critique-of-the-power-of-judgment-kant': 'no-english-print-isbn',
  'decline-and-fall-of-the-roman-empire-gibbon': 'no-english-print-isbn',
  'diplomacy-nicolson': 'no-english-print-isbn',
  'distant-wanderers-dorminey': 'no-english-print-isbn',
  'dostoevsky-berdyaev': 'no-english-print-isbn',
  'ecce-homo-nietzsche': 'no-english-print-isbn',
  'extraordinary-popular-delusions-and-the-madness-of-crowds-mackay': 'no-english-print-isbn',
  'foundations-of-arithmetic-frege': 'no-english-print-isbn',
  'general-history-of-music-burney': 'no-english-print-isbn',
  'governance-of-england-low': 'no-english-print-isbn',
  'green-felt-jungle-reid': 'no-english-print-isbn',
  'gulag-archipelago-solzhenitsyn': 'only-979-isbn',
  'handel-and-the-english-chapel-royal-burrows': 'no-english-print-isbn',
  'henri-iv-babelon': 'no-english-print-isbn',
  'i-led-3-lives-philbrick': 'no-english-print-isbn',
  'if-this-is-a-man-levi': 'no-english-print-isbn',
  'il-libro-dell-arte-cennini': 'no-english-print-isbn',
  'illusions-sully': 'no-english-print-isbn',
  'in-praise-of-idleness-russell': 'no-english-print-isbn',
  'interpretation-of-dreams-freud': 'no-english-print-isbn',
  'john-stuart-mill-capaldi': 'no-english-print-isbn',
  'lectures-on-string-theory-lust': 'no-english-print-isbn',
  'legitimacy-in-international-society-clark': 'no-english-print-isbn',
  'lives-of-the-artists-vasari': 'no-english-print-isbn',
  'looking-for-trouble-cowles': 'no-english-print-isbn',
  'married-love-stopes': 'no-english-print-isbn',
  'memories-dreams-reflections-jung': 'no-english-print-isbn',
  'mercantilism-heckscher': 'no-english-print-isbn',
  'methods-of-ethics-sidgwick': 'no-english-print-isbn',
  'micrographia-hooke': 'no-english-print-isbn',
  'mind-and-body-bain': 'no-english-print-isbn',
  'muqaddimah-khaldun': 'no-english-print-isbn',
  'on-the-great-highway-creelman': 'no-english-print-isbn',
  'perception-and-communication-broadbent': 'no-english-print-isbn',
  'philosophical-investigations-wittgenstein': 'no-english-print-isbn',
  'physiology-of-taste-savarin': 'no-english-print-isbn',
  'pillar-to-post-lancaster': 'no-english-print-isbn',
  'planet-and-glow-worm-sitwell': 'no-english-print-isbn',
  'pursuit-of-the-millennium-cohn': 'no-english-print-isbn',
  'quest-of-the-historical-jesus-schweitzer': 'no-english-print-isbn',
  'raw-and-the-cooked-strauss': 'no-english-print-isbn',
  'reconstruction-in-philosophy-dewey': 'no-english-print-isbn',
  'rights-of-others-benhabib': 'no-english-print-isbn',
  'social-bliss-considered-annet': 'no-english-print-isbn',
  'studies-in-hysteria-breuer': 'no-english-print-isbn',
  'theaetetus-plato': 'no-english-print-isbn',
  'thinking-to-some-purpose-stebbing': 'no-english-print-isbn',
  'thousand-sisters-shannon': 'no-english-print-isbn',
  'toleranz-im-konflikt-forst': 'no-english-print-isbn',
  'tory-radical-driver': 'no-english-print-isbn',
  'turner-gowing': 'no-english-print-isbn',
  'what-terrorists-want-richardson': 'no-english-print-isbn',
  'wisdom-of-life-schopenhauer': 'no-english-print-isbn',
  // Wide net W2 (Theo, Nov 21): no 978- English print edition in OL yet.
  'fall-of-rome-and-the-end-of-civilization-perkins': 'no-english-print-isbn',
  'fast-second-markides': 'no-english-print-isbn',
  'human-mind-winston': 'no-english-print-isbn',
  'immigrants-legrain': 'no-english-print-isbn',
  'likes-of-us-collins': 'no-english-print-isbn',
  'marcel-proust-tadie': 'no-english-print-isbn',
  'revolusi-reybrouck': 'no-english-print-isbn',
  // 2020s push (argmax #279, Jan 2 2027): no 978- English print edition in OL yet; search until a pin is sourced.
  'revolutionists-burke': 'no-english-print-isbn',
  'stuart-masters': 'no-english-print-isbn',
  'they-called-it-peace-benton': 'no-english-print-isbn',
  'tribal-morris': 'no-english-print-isbn',
  'what-s-left-cohen': 'no-english-print-isbn',
  // Shelf v8 and the Nov 22-23 intake (Theo, Nov 23): new works with no 978- English print edition, or only 979- ISBNs.
  'ai-advantage-robbins': 'only-979-isbn',
  'ai-native-lee': 'only-979-isbn',
  'alone-with-a-book-hadley': 'only-979-isbn',
  'best-decisions-you-ll-ever-make-altman': 'only-979-isbn',
  'bitter-struggle-buchanan': 'only-979-isbn',
  'but-you-don-t-look-autistic-at-all-smith': 'only-979-isbn',
  'castles-jones': 'only-979-isbn',
  'co-existence-mollick': 'only-979-isbn',
  'como-hacer-que-te-pasen-cosas-buenas-estape': 'no-english-print-isbn',
  'crossing-the-rubicon-danner': 'only-979-isbn',
  'defiant-hope-lubinska': 'only-979-isbn',
  'doctor-i-ve-found-a-lump-smith': 'only-979-isbn',
  'endless-tryout-kang': 'only-979-isbn',
  'forbidden-fruit-cale': 'only-979-isbn',
  'freedom-under-grace-prevost': 'only-979-isbn',
  'homo-terminus-greene': 'only-979-isbn',
  'human-advantage-utley': 'only-979-isbn',
  'lost-years-of-joseph-mitchell-schomburg': 'only-979-isbn',
  'make-me-well-tulleken': 'only-979-isbn',
  'maskiner-som-tenker-strumke': 'no-english-print-isbn',
  'mona-khan': 'only-979-isbn',
  'moral-revolution-bregman': 'only-979-isbn',
  'objects-of-desire-paul': 'only-979-isbn',
  'pen-garfield': 'only-979-isbn',
  'perfect-victims-kurd': 'only-979-isbn',
  'power-law-strategy-hardy': 'only-979-isbn',
  'private-diary-of-pope-francis-francis': 'only-979-isbn',
  'relational-energy-cameron': 'only-979-isbn',
  'resister-saque': 'no-english-print-isbn',
  'robot-and-the-gardener-sharma': 'only-979-isbn',
  'roll-the-calls-emanuel': 'only-979-isbn',
  'sleeping-beauties-byrne': 'only-979-isbn',
  'smarter-than-us-barss': 'only-979-isbn',
  'take-my-word-for-it-giggetts': 'only-979-isbn',
  'this-cursed-beautiful-land-gershkovich': 'only-979-isbn',
  'unexpected-life-steinem': 'only-979-isbn',
  // Nov 25 intake (Theo): 2027 upcoming books, 979 ISBNs only so far.
  'call-guerriero': 'only-979-isbn',
  'end-of-death-baccouche': 'only-979-isbn',
  'unfair-advantage-parrish': 'only-979-isbn',
  // tk: works re-keyed in argmax #207 (Theo).
  'born-of-this-land-yung': 'only-979-isbn',
  'refactoring-ui-wathan': 'no-english-print-isbn',
  'vanishing-family-kolker': 'only-979-isbn',
  'what-should-my-children-do-susskind': 'only-979-isbn',
  'women-writing-dangerously-atlas': 'only-979-isbn',
  'work-of-philosophy-henderson': 'only-979-isbn',
  // The Economist's best books of 2026 intake (Theo, Dec 5): only a 979 ISBN in print so far.
  'auslander-moritz': 'only-979-isbn',
  'biological-war-jacobsen': 'only-979-isbn',
  'butterfly-season-korsgaard': 'only-979-isbn',
  'hiroshima-8-15-tanimoto': 'only-979-isbn',
  'hot-type-jarvis': 'only-979-isbn',
  // Dec 2 release intake (Theo, Dec 7; argmax #252): only a 979 ISBN in print so far.
  'bait-dog-boy-rollins': 'only-979-isbn',
  'disasters-by-design-hillhouse': 'only-979-isbn',
  'lost-art-of-people-watching-moran': 'only-979-isbn',
  // 2026 year-end intake (Dec 20; argmax year-end PR): only a 979 ISBN in print so far.
  'depraved-dixon': 'only-979-isbn',
  'from-the-front-line-grossman': 'only-979-isbn',
  'how-to-kill-a-language-galer': 'only-979-isbn',
  'lone-wolf-weymouth': 'only-979-isbn',
  'restoring-childhood-gray': 'only-979-isbn',
  'scandal-in-konigsberg-clark': 'only-979-isbn',
  // Lenny's and Ravi's X picks (argmax #271, Dec 24): only a 979 ISBN in print so far.
  'young-money-raines': 'only-979-isbn',
};

const ed = (isbn, extra = {}) => ({ key: `ol:OL${isbn.slice(-4)}M`, isbn13: [isbn], language: 'eng', format: 'Paperback', date: '2000', ...extra });

test('ISBN helpers: check digits, 979 has no ISBN-10, X stays uppercase', () => {
  assert.equal(validIsbn13('978-0-14-044926-6'), '9780140449266');
  assert.equal(validIsbn13('9780140449267'), null);
  assert.equal(toIsbn10('9780140449266'), '0140449264');
  assert.equal(toIsbn10('9780804429573'), '080442957X');
  assert.equal(validIsbn13('9798600000001'), '9798600000001');
  assert.equal(toIsbn10('9798600000001'), null);
});

test('audio, ebook, microform and foreign editions are never chosen', () => {
  for (const format of ['Audio CD', 'MP3 CD', 'Kindle Edition', 'eBook', 'Electronic resource', 'Microform', '[sound recording] :', 'CD-ROM']) {
    assert.deepEqual(buyEdition([ed('9780140449266', { format })]), { search: true, reason: 'no-english-print-isbn' }, format);
  }
  assert.equal(buyEdition([ed('9783423091015', { language: 'ger' })]).search, true);
  // No language recorded: English only inside an English registration group.
  assert.equal(buyEdition([ed('9783423091015', { language: null })]).search, true);
  assert.equal(buyEdition([ed('9780140449266', { language: null })]).isbn13, '9780140449266');
});

test('978 beats 979, recorded English beats blank, paperback beats hardcover, then newest', () => {
  const pb = ed('9780140449266');
  assert.equal(buyEdition([ed('9798600000001'), pb]).isbn13, '9780140449266');
  assert.equal(buyEdition([ed('9780306406157', { language: null }), pb]).isbn13, '9780140449266');
  assert.equal(buyEdition([ed('9780306406157', { format: 'Hardcover', date: '2020' }), pb]).isbn13, '9780140449266');
  assert.equal(buyEdition([ed('9780306406157', { date: '2020' }), pb]).isbn13, '9780306406157');
  assert.deepEqual(buyEdition([pb]), { isbn13: '9780140449266', isbn10: '0140449264', format: 'Paperback', edition: 'ol:OL9266M' });
  assert.deepEqual(buyEdition([ed('9798600000001')]), { search: true, reason: 'only-979-isbn' });
  assert.deepEqual(buyEdition(undefined), { search: true, reason: 'no-english-print-isbn' });
});

test("Cooper's sample: POD mills and large print rank last; a mis-merged edition is never chosen", () => {
  const ok = ed('9780140449266', { format: 'Paperback', publisher: 'Penguin', date: '1990' });
  assert.equal(buyEdition([ed('9780306406157', { publisher: 'Dodo Press', date: '2007' }), ok]).isbn13, '9780140449266');
  assert.equal(buyEdition([ed('9780306406157', { publisher: 'CreateSpace Independent Publishing Platform', date: '2018' }), ok]).isbn13, '9780140449266');
  assert.equal(buyEdition([ed('9780306406157', { format: null, publisher: 'Random House Large Print', date: '2010' }), ok]).isbn13, '9780140449266');
  // Large print still beats a POD mill, and either beats having no link.
  assert.equal(buyEdition([ed('9780306406157', { publisher: 'Random House Large Print' })]).isbn13, '9780306406157');
  assert.equal(buyEdition([ed('9781854373144', { key: 'ol:OL8989740M', publisher: 'Tate Publishing' })]).search, true);
});

test("edition titles: a mismatched title is never chosen, a matching one wins, and it reaches buy.title", () => {
  const work = { title: 'Blake' };
  const titles = new Map([
    ['ol:OL1111M', { title: 'William Blake', subtitle: null }],
    ['ol:OL2222M', { title: 'Blake', subtitle: 'a biography' }],
  ]);
  const tate = ed('9781854373144', { key: 'ol:OL1111M' });
  const ackroyd = ed('9780345409935', { key: 'ol:OL2222M', date: '1990' });
  const untitled = ed('9780140449266', { key: 'ol:OL3333M', date: '2020' });
  assert.deepEqual(buyEdition([tate], work, titles), { search: true, reason: 'no-edition-with-this-title' });
  const b = buyEdition([tate, untitled, ackroyd], work, titles);
  assert.equal(b.isbn13, '9780345409935');
  assert.equal(b.title, 'Blake');
  assert.equal(buyEdition([untitled], work, titles).title, undefined);
  assert.equal(buyEdition([ed('9780306406157', { key: 'ol:OL9M' })], work, new Map([['isbn:9780306406157', { title: 'Blake' }]])).title, 'Blake');
});

test("Vera's rules: Read & Co. is print on demand; an unstated-format UC Press or Princeton e-ISBN is never chosen", () => {
  const ok = ed('9780140449266', { date: '1990' });
  assert.equal(buyEdition([ed('9780306406157', { publisher: 'Read & Co. Books', date: '2020' }), ok]).isbn13, '9780140449266');
  assert.equal(buyEdition([ed('9780520957770', { format: null, date: '2020' }), ok]).isbn13, '9780140449266');
  assert.equal(buyEdition([ed('9781400882007', { format: null, date: '2020' }), ok]).isbn13, '9780140449266');
  assert.equal(buyEdition([ed('9781400882007', { format: 'Paperback' })]).isbn13, '9781400882007');
});

test('the three works in the sample now link to the right edition', () => {
  const by = Object.fromEntries(visible.map((w) => [w.id, w.buy]));
  assert.notEqual(by['blake-ackroyd'].isbn10, '1854373145');
  assert.equal(by['american-colossus-brands'].isbn13, '9780307386779');
  assert.doesNotMatch(String(visible.find((w) => w.id === 'mutual-aid-kropotkin').editions.find((e) => (e.isbn13 || []).includes(by['mutual-aid-kropotkin'].isbn13))?.publisher), /dodo|biblio|createspace|independently/i);
});

test('the buy field has no price, stock, rating or ASIN', () => {
  assert.deepEqual(Object.keys(buyEdition([ed('9780140449266', { price: '$9' })])).sort(), ['edition', 'format', 'isbn10', 'isbn13']);
});

// The whole visible catalog, picks included, as the build sees it.
const ov = readOverlay(join(root, 'data'));
const editorial = Object.fromEntries(Object.entries(ov.editorial || {}).map(([id, t]) => [id, parseEditorial(id, t)]));
const topics = applySite(parseBooks(readFileSync(join(root, 'data/BOOKS.md'), 'utf8')), { subjects: parseSubjects(ov.subjects), books: parseSiteBooks(ov.books), editorial }, FICTION_TOPICS);
const { works, picks } = parseCatalog(ov.catalog, new Set(topics.flatMap((t) => t.books.map((b) => b.id))));
const visible = [...works, ...Object.values(picks)];
const PINS = parseBuyPins(readFileSync(new URL('../data/catalog/buy-pins.tsv', import.meta.url), 'utf8'));

test('every visible catalog work has a verified print edition or a known search fallback', () => {
  assert.ok(visible.length > 1000, `catalog loaded (${visible.length})`);
  const search = {};
  for (const w of visible) {
    assert.ok(w.buy, `${w.id}: no buy field`);
    if (w.buy.search) {
      search[w.id] = w.buy.reason;
      continue;
    }
    // A buy-pins.tsv ASIN (WS-61): no 978- edition, the ASIN read off the untagged amazon.com page it cites.
    if (w.buy.asin && PINS.get(w.id)?.asin === w.buy.asin) {
      assert.equal(verifiedAsin(w), w.buy.asin, w.id);
      continue;
    }
    assert.equal(validIsbn13(w.buy.isbn13), w.buy.isbn13, w.id);
    assert.ok(w.buy.isbn13.startsWith('978'), w.id);
    assert.equal(w.buy.isbn10, toIsbn10(w.buy.isbn13), w.id);
    // A buy-pins.tsv edition (publisher's page, exact ISBN) need not be one of the catalog's editions.
    if (w.buy.source && PINS.get(w.id)?.isbn13 === w.buy.isbn13) continue;
    const e = w.editions.find((x) => (x.isbn13 || []).includes(w.buy.isbn13));
    assert.ok(e, `${w.id}: the chosen ISBN is one of the work's own editions`);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(search).sort()), KNOWN_SEARCH);
});

// buy-pins.tsv (Theo, Nov 9; "Buy on Amazon" opens the book itself): a pin fills only a work with no verified buy.
test('a buy pin fills a work with no verified edition, never replaces one, and skips 979 and non-print rows', () => {
  const pins = parseBuyPins('# c\nwork_id\tisbn13\tformat\tsource_url\tnote\na\t9780593831274\tpaperback\thttps://penguinrandomhouse.com/books/747326/\tx\nb\t9798217153602\thardcover\thttps://x.example/\t\nc\t9780593831274\tebook\thttps://x.example/\t\nd\t9780593831274\thardcover\thttp://x.example/\t\n');
  assert.deepEqual([...pins.keys()], ['a']);
  const work = { id: 'a', title: 'America, América' };
  assert.deepEqual(pinnedBuy(work, { search: true, reason: 'no-english-print-isbn' }, pins), { isbn13: '9780593831274', isbn10: '0593831276', format: 'paperback', edition: null, title: 'America, América', source: 'https://penguinrandomhouse.com/books/747326/' });
  const verified = { isbn13: '9780140449150', isbn10: '0140449159', title: 'America, América' };
  assert.equal(pinnedBuy(work, verified, pins), verified);
  assert.deepEqual(pinnedBuy({ ...work, id: 'z' }, { search: true }, pins), { search: true });
  // prefer "us" (Iris and Atlas, Nov 9): the US print edition wins over a verified UK one; any other value doesn't.
  const us = parseBuyPins('work_id\tisbn13\tformat\tsource_url\tnote\tprefer\na\t9780593735077\thardcover\thttps://x.example/\tUS\tus\nb\t9780593735077\thardcover\thttps://x.example/\t\tyes\n');
  assert.equal(us.get('a').prefer, true);
  assert.equal(us.get('b').prefer, undefined);
  assert.equal(pinnedBuy(work, verified, us).isbn13, '9780593735077');
  assert.equal(pinnedBuy({ ...work, id: 'b' }, verified, us), verified);
  // asin (WS-61): only with no ISBN-10, a B0 ASIN, and an untagged amazon.com page for it among the sources.
  const asin = parseBuyPins('work_id\tisbn13\tformat\tsource_url\tnote\tprefer\tasin\tkindle_only\tasin_title\n'
    + 'a\t9798217379743\thardcover\thttps://pub.example/ https://www.amazon.com/Book/dp/B0TEST1234\t\t\tB0TEST1234\t\tAmérica, América: A New History\n'
    + 'b\t\tpaperback\thttps://www.amazon.com/dp/B0TEST1234\t\t\tB0TEST1234\t\tB\n'
    + 'c\t9780593735077\thardcover\thttps://www.amazon.com/dp/B0TEST1234\t\t\tB0TEST1234\t\tC\n'
    + 'd\t\tpaperback\thttps://www.amazon.com/dp/B0TEST1234?tag=x-20\t\t\tB0TEST1234\t\tD\n'
    + 'e\t\tpaperback\thttps://www.amazon.com/dp/B0OTHER123\t\t\tB0TEST1234\t\tE\n'
    + 'f\t\tpaperback\thttps://www.amazon.com/dp/B0TEST1234\t\t\tB0TEST1234\t\t\n');
  assert.deepEqual([...asin.keys()], ['a', 'b'], 'f: no asin_title');
  const pa = pinnedBuy(work, { search: true, reason: 'only-979-isbn' }, asin);
  assert.equal(pa.asin, 'B0TEST1234');
  assert.equal(pa.asinSource, 'https://www.amazon.com/Book/dp/B0TEST1234');
  assert.equal(pa.isbn10, null);
  // The buy's title is Amazon's, so verifiedAsin really compares: a page for another book fails.
  assert.equal(pa.title, 'América, América: A New History');
  assert.equal(verifiedAsin({ ...work, buy: pa }), 'B0TEST1234');
  assert.equal(verifiedAsin({ ...work, buy: pinnedBuy({ ...work, id: 'b' }, { search: true }, asin) }), null, 'Amazon title "B" is not this work');
  // Print by default (Iris on #306); kindle only with kindle_only=yes and a note saying no print edition exists.
  const k = parseBuyPins('work_id\tisbn13\tformat\tsource_url\tnote\tprefer\tasin\tkindle_only\tasin_title\n'
    + 'a\t\tKindle\thttps://www.amazon.com/dp/B0TEST1234\tno print edition exists\t\tB0TEST1234\tyes\tA\n'
    + 'b\t\tKindle\thttps://www.amazon.com/dp/B0TEST1234\tKindle\t\tB0TEST1234\t\tB\n'
    + 'c\t\tKindle\thttps://www.amazon.com/dp/B0TEST1234\tKindle\t\tB0TEST1234\tyes\tC\n'
    + 'd\t\t\thttps://www.amazon.com/dp/B0TEST1234\t\t\tB0TEST1234\t\tD\n');
  assert.deepEqual([...k.keys()], ['a']);
  assert.equal(pinnedBuy(work, { search: true }, k).kindleOnly, true);
});

test('an edition named by exact ISBN on its publisher page gets a direct link', async () => {
  const { buyEdition: be } = await import('../scripts/catalog.mjs');
  const { verifiedIsbn10: v } = await import('../scripts/buy.mjs');
  const editions = [{ key: 'ol:OL48183989M', isbn13: ['9780760383179'], format: 'hardcover', language: 'eng' }];
  const work = (record, fields = ['editions']) => ({ title: 'Logos That Last', editions, provenance: [{ source: 'publisher', record, fields }] });
  const good = work('https://www.quarto.com/books/9780760383179/logos-that-last');
  const b = be(editions, good, new Map());
  assert.equal(b.title, 'Logos That Last');
  assert.equal(v({ ...good, buy: b }), '0760383170');
  for (const w of [work('https://www.quarto.com/books/logos-that-last'), work('https://example.com/books/19780760383179'), work('https://www.quarto.com/books/9780760383179/x', ['first_published']), { ...good, provenance: [{ source: 'openlibrary', record: '9780760383179', fields: ['editions'] }] }]) {
    assert.equal(v({ ...w, buy: be(editions, w, new Map()) }), null);
  }
  const live = readFileSync(new URL('../site/book/logos-that-last-peters/index.html', import.meta.url), 'utf8');
  assert.match(live, /href="https:\/\/www\.amazon\.com\/dp\/0760383170\?tag=stoareads-20"/);
});

// Prefer US editions (WS-61, Atlas, Nov 9): a non-UK edition with a recorded print binding outranks a UK one; a
// formatless record (maybe the ebook) never displaces a UK print edition, and a UK edition still links when alone.
test('a US print edition beats a UK one; a formatless US record does not', () => {
  const uk = { key: 'ol:UK', isbn13: ['9780241973844'], publisher: 'Penguin Books, Limited', format: 'paperback', language: 'eng', date: '2019' };
  const us = { key: 'ol:US', isbn13: ['9781594634925'], publisher: 'Riverhead Books', format: 'paperback', language: 'eng', date: '2018' };
  const usBare = { ...us, key: 'ol:USB', format: null };
  assert.equal(buyEdition([uk, us]).isbn13, '9781594634925');
  assert.equal(buyEdition([us, uk]).isbn13, '9781594634925');
  assert.equal(buyEdition([uk, usBare]).isbn13, '9780241973844');
  assert.equal(buyEdition([uk]).isbn13, '9780241973844');
  const ukByPrefix = { ...uk, key: 'ol:UK2', isbn13: ['9781847941831'], publisher: 'Random House' };
  assert.equal(buyEdition([ukByPrefix, us]).isbn13, '9781594634925', 'a UK registrant prefix counts');
  // Iris on #310: Open Library files US ISBNs under a UK distributor name; a US registrant block wins over it.
  const norton = { key: 'ol:NORTON', isbn13: ['9780393354324'], publisher: 'Norton & Company Limited, W. W.', format: 'paperback', language: 'eng', date: '2017' };
  const faber = { key: 'ol:FABER', isbn13: ['9780571334650'], publisher: 'Faber & Faber', format: 'paperback', language: 'eng', date: '2017' };
  assert.equal(buyEdition([faber, norton]).isbn13, '9780393354324', 'a Norton 978-0-393 paperback beats a Faber one');
  assert.equal(buyEdition([norton, faber]).isbn13, '9780393354324');
  // Vera on #310: a US block never overrides a UK imprint name or prefix; Viking UK 978-0-670-9 is UK.
  const vikingUk = { key: 'ol:VUK', isbn13: ['9780670922635'], publisher: 'PENGUIN GROUP', format: 'paperback', language: 'eng', date: '2015' };
  const penguinUs = { key: 'ol:PUS', isbn13: ['9780143127130'], publisher: 'Penguin Books', format: 'paperback', language: 'eng', date: '2015' };
  assert.equal(buyEdition([vikingUk, penguinUs]).isbn13, '9780143127130');
  const picadorUsa = { key: 'ol:PIC', isbn13: ['9781250118363'], publisher: 'Picador USA', format: 'paperback', language: 'eng', date: '2017' };
  const harperUk = { key: 'ol:HUK', isbn13: ['9780007547999'], publisher: 'HARPER COLLINS', format: 'paperback', language: 'eng', date: '2017' };
  assert.equal(buyEdition([harperUk, picadorUsa]).isbn13, '9781250118363', '"Picador USA" is not a UK imprint');
  // Pass 2: an imprint name both countries use (Picador, Weidenfeld) is decided by the ISBN block.
  const picadorUs = { key: 'ol:PIC2', isbn13: ['9780312420093'], publisher: 'Picador', format: 'paperback', language: 'eng', date: '2001' };
  const picadorUk = { key: 'ol:PUK', isbn13: ['9780141187099'], publisher: 'Penguin Books, Limited', format: 'paperback', language: 'eng', date: '2002' };
  assert.equal(buyEdition([picadorUk, picadorUs]).isbn13, '9780312420093', 'Picador on 978-0-312 is Picador USA');
  const panPicador = { key: 'ol:PAN', isbn13: ['9781447299325'], publisher: 'Picador', format: 'paperback', language: 'eng', date: '2015' };
  const pengUs = { key: 'ol:PUS2', isbn13: ['9780143127130'], publisher: 'Penguin Books', format: 'paperback', language: 'eng', date: '2015' };
  assert.equal(buyEdition([panPicador, pengUs]).isbn13, '9780143127130', 'Pan Macmillan Picador (UK block) stays UK');
  const grove = { key: 'ol:GW', isbn13: ['9780802130624'], publisher: 'Grove Weidenfeld', format: 'paperback', language: 'eng', date: '1992' };
  const ukLtd = { key: 'ol:ULTD', isbn13: ['9780330327206'], publisher: 'Pan Books', format: 'paperback', language: 'eng', date: '1992' };
  assert.equal(buyEdition([ukLtd, grove]).isbn13, '9780802130624', 'Grove Weidenfeld on 978-0-802 is US');
  const canada = { ...us, key: 'ol:CA', isbn13: ['9780345810939'], publisher: 'Knopf Canada' };
  assert.equal(buyEdition([canada, us]).isbn13, '9781594634925', 'a Canadian imprint is not the US edition');
});
