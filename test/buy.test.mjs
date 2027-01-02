import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buyConfig, readBuyConfig, buyLink, buyLinkHtml, isbn13, isbn10, verifiedIsbn10, verifiedAsin, directId, titleMatches, searchText, DISCLOSURE } from '../scripts/buy.mjs';
import { readFileSync } from 'node:fs';
import { parseCatalog } from '../scripts/catalog.mjs';
import { readOverlay, parseBooks, FICTION_TOPICS } from '../scripts/books.mjs';
import { applySite, parseSiteBooks, parseSubjects, parseEditorial } from '../scripts/site-data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const off = buyConfig();
const tagged = buyConfig({ tag: 'test-20', disclosureEnabled: true });

// Works with no English print 978 edition, so they always search (catalog/HEALTH.md §2, Ledger):
// two classics with no English print ISBN, two recent books with only 979 ISBNs (no ISBN-10).
// A change here is a catalog change: review it, don't just update the list.
// Plus works where no edition title matches the work's, and recent books whose chosen edition has no title
// in the 2026-10-31 OL editions dump yet (they link once a later dump has it).
const KNOWN_SEARCH = [
  // Mental models sweep (argmax #277, Jan 1 2027): no OL edition title in the dump yet; search until a later dump has one.
  '5-elements-of-effective-thinking-burger', 'calling-bullshit-bergstrom', 'charlie-munger-griffin', 'decisive-heath',
  'great-mental-models-street', 'great-mental-models-volume-3-beaubien', 'great-mental-models-volume-4-parrish',
  'how-to-decide-duke', 'mental-models-heal', 'model-thinker-page', 'risk-savvy-how-to-make-good-decisions-gigerenzer',
  'seeking-wisdom-bevelin', 'sources-of-power-klein', 'super-thinking-weinberg', 'thinking-101-ahn',
  // Classics the owner asked for, with The Millionaire Next Door (argmax #272, Theo, Dec 27): no OL edition title in the dump yet.
  '100-startup-guillebeau', '4-hour-workweek-ferriss', 'blue-ocean-strategy-kim',
  'bogleheads-guide-to-investing-larimore', 'built-to-last-collins', 'common-stocks-and-uncommon-profits-fisher',
  'drive-pink', 'e-myth-revisited-gerber', 'essays-of-warren-buffett-buffett',
  'four-pillars-of-investing-bernstein', 'great-by-choice-collins', 'grinding-it-out-kroc',
  'hatching-twitter-bilton', 'house-of-morgan-chernow', 'how-the-mighty-fall-collins',
  'i-will-teach-you-to-be-rich-sethi', 'little-book-that-beats-the-market-greenblatt', 'lords-of-easy-money-leonard',
  'losing-my-virginity-branson', 'manager-s-path-fournier', 'margin-of-safety-klarman',
  'millionaire-next-door-stanley', 'most-important-thing-marks', 'outliers-gladwell',
  'personal-mba-kaufman', 'positioning-ries', 'pour-your-heart-into-it-schultz',
  'rework-fried', 'security-analysis-graham', 'simple-path-to-wealth-collins',
  'so-good-they-can-t-ignore-you-newport', 'speed-of-trust-covey', 'stocks-for-the-long-run-siegel',
  'think-and-grow-rich-hill', 'total-money-makeover-ramsey', 'traction-weinberg',
  'you-can-be-a-stock-market-genius-greenblatt', 'your-money-or-your-life-robin',
  // Lenny's and Ravi's X picks (argmax #271, Theo, Dec 24): no OL edition title in the dump yet.
  '7-powers-helmer', 'good-to-great-collins', 'how-to-measure-anything-hubbard',
  'sprint-knapp', 'switch-heath', 'thinking-sideways-shahade', 'young-money-raines',
  // 2026 year-end intake (Dec 20): no OL edition title yet; search until a later dump has one.
  'advance-britannia-allport', 'paul-celan-arno', 'exit-stalin-smith',
  'cherokees-narrett', 'book-of-kells-whitworth', 'laws-of-thought-griffiths',
  'from-the-front-line-grossman', 'restoring-childhood-gray', 'steppe-and-its-empires-khodarkovsky',
  'lost-worlds-wyman', '1942-parshall', 'death-of-an-ordinary-man-perry',
  'q-watson', 'call-it-evil-neiman', 'depraved-dixon',
  'age-of-alchemy-chapman', 'bad-influence-cohen', 'despite-it-all-pearce',
  'every-last-fish-george', 'hidden-guests-barneoud', 'how-to-change-a-memory-ramirez',
  'maria-theresa-bassett', 'crick-cobb', 'vermeer-dixon',
  'mirror-of-great-britain-jackson', 'brothers-grimm-schmiesing', 'allies-at-war-bouverie',
  'scandal-in-konigsberg-clark', 'boundless-deep-holmes', 'john-and-paul-leslie',
  'lone-wolf-weymouth', 'artists-siblings-visionaries-mackrell', 'nation-of-strangers-temelkuran',
  'stalins-apostles-senior', 'escape-from-kabul-bartlett', 'three-years-on-fire-kurkov',
  'dad-brain-saxbe', 'like-follow-subscribe-latifi', 'how-to-rule-the-world-baker',
  'homesick-for-a-world-unknown-horn', 'not-built-in-a-day-southon', 'telephone-gleick',
  'american-girl-fitzsimons', 'yuppies-gottlieb', 'how-to-kill-a-language-galer',
  'redwood-macintyre', 'in-defense-of-sunlight-jacobsen', 'big-time-vanderkam',
  'shadow-before-the-flame-katz', 'days-of-love-and-rage-gopal', 'theater-verini',
  'in-trees-moor', 'how-to-win-a-trade-war-keynes', 'bonfire-of-the-murdochs-sherman',
  'stay-alive-buruma', 'savage-mind-treuer', 'black-death-asbridge',
  'insatiable-machine-jackson', 'walk-conley', 'stolen-revolution-torbati',
  'traumatized-liu', 'everybody-loses-funt',
  'democracy-in-america', 'decisive-wars-of-history-hart', // successor row in buy-exceptions.tsv (#309)
  // Recent-gap sweep (Theo, Nov 15): no 978- English print edition in OL yet; search until a pin is sourced.
  'book-of-lives-atwood', 'john-lewis-greenberg', 'short-nights-of-the-shadow-catcher-egan',
  // The Nov 8 2026 book intake: no 978 ISBN and no sourced ASIN pin yet (WS-61 leftovers, Theo, Nov 9).
  'every-product-manager-s-first-90-days-franck', 'messy-jobs-garicano', 'shape-up-singer',
  // Wide net W1 (Theo, Nov 21): OL's one edition has no ISBN; search until a pin is sourced.
  'ottoman-age-of-exploration-casale',
  // Wide net W3d (Theo, Nov 22): no 978- English print edition in OL yet, or none verified; search until a pin is sourced.
  'america-duhamel',
  'and-tyler-too-seager',
  'coming-of-age-beauvoir',
  'david-tennant-and-the-gargoyle-years-luke',
  'diaries-hall',
  'diary-of-dudley-ryder-1715-1716-ryder',
  'dicing-with-death-senn',
  'english-lady-in-chinese-turkestan-macartney',
  'estates-hanley',
  'expression-of-emotions-in-man-and-animals-darwin',
  'florentine-art-under-fire-hartt',
  'foul-and-the-fragrant-corbin',
  'foundations-of-economic-analysis-samuelson',
  'gardener-s-labyrinth-traeger',
  'global-cold-war-westad',
  'hostage-cop-bolz',
  'malintzin-s-choices-townsend',
  'meteorites-bevan',
  'night-falls-fast-jamison',
  'our-foreign-affairs-mowrer',
  'reality-of-god-and-the-problem-of-evil-davies',
  'richard-wagner-watson',
  'selected-letters-of-martha-gellhorn-gellhorn',
  'shadow-of-blooming-grove-russell',
  'tales-by-japanese-soldiers-tamayama',
  'world-apart-grudzinski',
  // Wide net W3c (Theo, Nov 21): no 978- English print edition in OL yet, or none verified; search until a pin is sourced.
  'aesthetics-beardsley',
  'african-scenery-and-animals-daniell',
  'age-of-reform-hofstadter',
  'beast-in-the-garden-baron',
  'berger-on-drawing-berger',
  'blue-monday-coleman',
  'book-of-black-magic-and-of-pacts-waite',
  'book-of-spiders-bristowe',
  'campi-phlegraei-hamilton',
  'cell-miller',
  'chinggis-khan-biran',
  'church-and-the-left-michnik',
  'communists-and-their-law-hazard',
  'condizioni-politiche-e-amministrative-della-sicilia-franchetti',
  'curtains-tynan',
  'cyprus-1957-1963-markides',
  'david-hockney-by-david-hockney-hockney',
  'dawn-and-twilight-of-zoroastrianism-zaehner',
  'desert-of-death-docherty',
  'designer-s-art-rand',
  'dynamics-of-reason-friedman',
  'ecology-of-oil-santiago',
  'elinor-fettiplace-s-receipt-book-spurling',
  'far-enemy-gerges',
  'fight-is-for-democracy-packer',
  'french-wars-of-religion-1562-1629-holt',
  'h2o-ball',
  'henry-irving-irving',
  'hippocratic-writings-hippocrates',
  'historical-relation-of-the-island-ceylon-knox',
  'history-of-crises-under-the-national-banking-system-sprague',
  'history-of-european-liberalism-ruggiero',
  'labour-after-communism-mandel',
  'language-of-thought-fodor',
  'laughing-diplomat-vare',
  'letter-on-corpulence-addressed-to-the-public-banting',
  'letter-to-the-women-of-england-robinson',
  'letters-of-mozart-and-his-family-mozart',
  'ludwig-wittgenstein-kanterian',
  'mass-psychology-and-other-writings-freud',
  'measure-of-emptiness-gohlke',
  'nationalism-kedourie',
  'nature-s-perfect-food-dupuis',
  'night-to-remember-lord',
  'nudity-barcan',
  'on-nature-and-language-chomsky',
  'opium-empire-and-the-global-political-economy-trocki',
  'paris-montpellier-ladurie',
  'pendulum-of-war-barr',
  'playground-of-the-far-east-weston',
  'power-of-the-purse-ferguson',
  'riddle-of-the-tsangpo-gorges-ward',
  'road-to-survival-vogt',
  'socialist-offensive-davies',
  'song-of-america-mardikian',
  'southern-california-mcwilliams',
  'stonehenge-richards',
  'sublime-monk',
  'swasarnt-nerf-s-gay-guides-for-1949-hagius',
  'te-pito-te-henua-thomson',
  'time-stood-still-portheim',
  'tormented-hope-dillon',
  'treatise-on-the-difference-between-temporal-and-eternal-nieremberg',
  'venice-lane',
  'wealth-and-income-of-the-people-of-the-king',
  // Wide net W3b (Theo, Nov 21): no 978- English print edition in OL yet, or none verified; search until a pin is sourced.
  'ape-primitive-man-and-child-luria',
  'atlas-of-the-roman-world-cornell',
  'becoming-obama',
  'blair-years-campbell',
  'breaking-the-code-brandreth',
  'bright-levant-smith',
  'case-against-the-nazi-war-criminals-jackson',
  'century-of-the-detective-thorwald',
  'challenge-of-pain-melzack',
  'china-transformed-wong',
  'concise-history-of-modern-india-metcalf',
  'dark-side-of-democracy-mann',
  'defeat-into-victory-slim',
  'denial-of-empire-perkins',
  'digital-cash-brunton',
  'digital-decisioning-taylor',
  'empire-lieven',
  'english-society-1660-1832-clark',
  'ethnology-of-easter-island-metraux',
  'existential-psychotherapy-yalom',
  'farthest-north-nansen',
  'feudal-society-bloch',
  'five-ages-of-the-universe-adams',
  'food-of-china-anderson',
  'george-vi-bradford',
  'goths-heather',
  'hagarism-crone',
  'hieroglyphics-betro',
  'history-of-england-from-the-accession-of-james-macaulay',
  'history-of-indian-cricket-docker',
  'hitler-s-pope-cornwell',
  'how-does-government-listen-to-scientists-craig',
  'icelandic-culture-nordal',
  'in-europe-mak',
  'inner-life-of-syria-palestine-and-the-holy-burton',
  'inquiry-into-the-causes-and-effects-of-the-jenner',
  'istanbul-freely',
  'la-sicilia-e-gli-alleati-patti',
  'leonardo-da-vinci-clark',
  'leonardo-da-vinci-villata',
  'less-than-human-smith',
  'life-of-andrew-jackson-parton',
  'living-wages-equal-wages-figart',
  'making-movies-lumet',
  'man-on-his-nature-sherrington',
  'metaphors-of-memory-draaisma',
  'mortal-questions-nagel',
  'mrs-duberly-s-war-duberly',
  'murderers-anslinger',
  'my-country-and-my-people-yutang',
  'mystery-of-capital-soto',
  'myth-of-egypt-and-its-hieroglyphs-in-european-iversen',
  'nature-of-money-ingham',
  'near-east-beaton',
  'new-england-mind-miller',
  'nixon-agonistes-wills',
  'no-man-alone-penfield',
  'not-by-bread-alone-stefansson',
  'omphalos-gosse',
  'on-adam-smith-s-wealth-of-nations-fleischacker',
  'order-without-law-ellickson',
  'outlines-of-the-life-of-shakespeare-phillipps',
  'pakistan-sayeed',
  'past-and-future-of-america-s-economy-atkinson',
  'political-writings-and-speeches-pearse',
  'private-memoirs-of-the-court-of-napoleon-roquefort',
  'question-of-technique-lanyado',
  'reading-nation-in-the-romantic-period-clair',
  'real-and-the-unreal-davidson',
  'reconstructing-archaeology-shanks',
  'regulating-aversion-brown',
  'remnants-of-war-mueller',
  'romans-and-aliens-balsdon',
  'secret-power-of-beauty-armstrong',
  'sex-and-society-in-sweden-linner',
  'sketches-of-persia-malcolm',
  'sophistic-movement-kerferd',
  'speeches-from-the-dock-or-protests-of-irish-sullivan',
  'statistics-of-deadly-quarrels-richardson',
  'story-of-ceylon-ludowyk',
  'they-knew-lincoln-washington',
  'travels-through-arabia-and-other-countries-in-the-niebuhr',
  'turbulent-years-bernstein',
  'understanding-japanese-society-hendry',
  'understanding-philosophy-of-science-ladyman',
  'unfinished-song-jara',
  'us-foreign-policy-lippmann',
  'vertebrate-paleontology-and-evolution-carroll',
  'visible-hand-chandler',
  'week-with-gandhi-fischer',
  'white-spider-harrer',
  'with-napoleon-in-russia-vincence',
  'world-in-trance-schwarzschild',
  // Wide net W3a (Theo, Nov 21): no 978- English print edition in OL yet; search until a pin is sourced.
  'abraham-lincoln-hay',
  'administrative-process-landis',
  'appeal-from-the-new-to-the-old-whigs-burke',
  'art-bell',
  'arts-and-man-stites',
  'assignment-to-catastrophe-spears',
  'at-risk-blaikie',
  'behind-the-shield-niederhoffer',
  'being-and-time-heidegger',
  'bird-in-the-bush-moss',
  'bits-and-pieces-goldberg',
  'book-of-the-courtier-castiglione',
  'chips-channon',
  'condition-of-england-masterman',
  'constantinople-amicis',
  'critique-of-pure-reason-kant',
  'critique-of-the-power-of-judgment-kant',
  'decline-and-fall-of-the-roman-empire-gibbon',
  'diplomacy-nicolson',
  'distant-wanderers-dorminey',
  'dostoevsky-berdyaev',
  'ecce-homo-nietzsche',
  'extraordinary-popular-delusions-and-the-madness-of-crowds-mackay',
  'foundations-of-arithmetic-frege',
  'general-history-of-music-burney',
  'governance-of-england-low',
  'green-felt-jungle-reid',
  'gulag-archipelago-solzhenitsyn',
  'handel-and-the-english-chapel-royal-burrows',
  'henri-iv-babelon',
  'i-led-3-lives-philbrick',
  'if-this-is-a-man-levi',
  'il-libro-dell-arte-cennini',
  'illusions-sully',
  'in-praise-of-idleness-russell',
  'interpretation-of-dreams-freud',
  'john-stuart-mill-capaldi',
  'lectures-on-string-theory-lust',
  'legitimacy-in-international-society-clark',
  'lives-of-the-artists-vasari',
  'looking-for-trouble-cowles',
  'married-love-stopes',
  'memories-dreams-reflections-jung',
  'mercantilism-heckscher',
  'methods-of-ethics-sidgwick',
  'micrographia-hooke',
  'mind-and-body-bain',
  'muqaddimah-khaldun',
  'on-the-great-highway-creelman',
  'perception-and-communication-broadbent',
  'philosophical-investigations-wittgenstein',
  'physiology-of-taste-savarin',
  'pillar-to-post-lancaster',
  'planet-and-glow-worm-sitwell',
  'pursuit-of-the-millennium-cohn',
  'quest-of-the-historical-jesus-schweitzer',
  'raw-and-the-cooked-strauss',
  'reconstruction-in-philosophy-dewey',
  'rights-of-others-benhabib',
  'social-bliss-considered-annet',
  'studies-in-hysteria-breuer',
  'theaetetus-plato',
  'thinking-to-some-purpose-stebbing',
  'thousand-sisters-shannon',
  'toleranz-im-konflikt-forst',
  'tory-radical-driver',
  'tractatus-theologico-politicus-spinoza',
  'turner-gowing',
  'what-terrorists-want-richardson',
  'wisdom-of-life-schopenhauer',
  // Wide net W2 (Theo, Nov 21): no 978- English print edition in OL yet; search until a pin is sourced.
  'fall-of-rome-and-the-end-of-civilization-perkins',
  'fast-second-markides',
  'human-mind-winston',
  'immigrants-legrain',
  'likes-of-us-collins',
  'marcel-proust-tadie',
  'revolusi-reybrouck',
  'stuart-masters',
  'they-called-it-peace-benton',
  'tribal-morris',
  'what-s-left-cohen',
  // Ingest intake 1 (OL mini-dump, Nov 8): the mini-dump has no edition titles, so these search until a full dump has them.
  'being-mortal',
  // Genres v2 intake 2: no publisher print page found yet (Theo, Nov 10).
  'barbarians-at-the-gate-burrough', 'business-adventures-brooks',
  'working-backwards-bryar', 'steve-jobs-isaacson', 'one-up-on-wall-street-lynch', 'never-split-the-difference-voss',
  // Genres v2 intake 3 (Nov 11): the runner's mini-dump has no edition titles, so these search until each has a
  // sourced pin in buy-pins.tsv or a full dump has its edition (Theo; follow-up data PR).
  'competing-against-luck-christensen', 'crossing-the-chasm-moore', 'dealers-of-lightning-hiltzik', 'don-t-make-me-think-krug',
  'facebook-effect-kirkpatrick', 'founders-at-work-livingston', 'innovators-isaacson',
  'losing-the-signal-mcnish', 'no-filter-frier',
  'paypal-wars-jackson', 'revolution-in-the-valley-hertzfeld',
  'show-stopper-zachary', 'softwar-symonds', 'venture-deals-feld',
  // Sneaker Wars came in through a mini dump with no edition titles; search until a pin is sourced.
  'sneaker-wars-smit',
  // A club add: The House of Dimon has no first-party edition page we can reach (wiley.com robots); search until a pin is sourced.
  'house-of-dimon-crisafulli',
  // Held-back intake (Theo, Nov 15): 85 works from mini dumps with no edition titles; search until each has a sourced pin.
  'adventures-in-the-screen-trade-goldman', 'american-power-and-the-new-mandarins-chomsky',
  'animals-in-translation-grandin', 'are-we-smart-enough-to-know-how-smart-waal', 'autobiography-russell',
  'beautiful-question-wilczek', 'bed-of-procrustes-taleb', 'between-the-woods-and-the-water-fermor',
  'beyond-fear-schneier', 'big-picture-carroll', 'black-software-mcilwain', 'body-of-secrets-bamford',
  'brainstorms-dennett', 'broken-money-alden', 'chokepoint-capitalism-giblin', 'climate-book-thunberg',
  'coal-freese', 'code-of-capital-pistor', 'coercion-rushkoff', 'coming-wave-suleyman', 'crying-in-h-mart-zauner',
  'discarded-image-lewis', 'dumbing-us-down-gatto', 'dying-of-whiteness-metzl', 'empire-of-illusion-hedges',
  'empire-of-their-own-gabler', 'faith-of-my-fathers-mccain', 'farewell-to-alms-clark', 'fluent-forever-wyner',
  'golden-spruce-vaillant', 'great-starvation-experiment-tucker', 'greater-journey-mccullough',
  'history-of-knowledge-doren', 'hot-flat-and-crowded-friedman', 'how-children-fail-holt',
  'how-proust-can-change-your-life-botton', 'i-know-why-the-caged-bird-sings-angelou',
  'ideological-origins-of-the-american-revolution-bailyn', 'image-of-the-city-lynch',
  'in-the-company-of-crows-and-ravens-marzluff', 'in-the-land-of-invented-languages-okrent', 'invisible-hook-leeson',
  'is-that-a-fish-in-your-ear-bellos', 'korea-winchester', 'last-chance-to-see-adams',
  'le-ton-beau-de-marot-hofstadter', 'league-of-denial-wada', 'letters-of-vincent-van-gogh-gogh',
  'look-me-in-the-eye-robison', 'loudest-voice-in-the-room-sherman', 'lucifer-effect-zimbardo',
  'manufacturing-consent-herman', 'medieval-bodies-hartnell', 'my-autobiography-chaplin',
  'my-philosophical-development-russell', 'myth-america-kruse', 'nationalization-of-the-masses-mosse',
  'orchid-thief-orlean', 'parting-the-waters-branch', 'pensees-pascal',
  'perfectly-reasonable-deviations-from-the-beaten-track-feynman', 'phantoms-in-the-brain-neurology',
  'plutopia-brown', 'predictably-irrational-ariely', 'puzzle-palace-bamford', 'reading-lolita-in-tehran-nafisi',
  'revenge-of-gaia-lovelock', 'rise-and-kill-first-bergman', 'secret-lives-of-colour-clair',
  'shadow-factory-bamford', 'shady-characters-houston', 'sleepwalkers-koestler', 'strangers-to-ourselves-aviv',
  'surrender-bono', 'sync-strogatz', 'syntactic-structures-chomsky', 'technics-and-civilization-mumford',
  'through-the-language-glass-deutscher', 'time-of-gifts-fermor', 'we-are-bellingcat-higgins',
  'who-paid-the-piper-saunders', 'why-i-write-orwell', 'why-only-us-berwick', 'wild-places-macfarlane',
  'zen-in-the-art-of-writing-bradbury',
    // Intake 3b (the two books the early exclude had dropped, #428): same reason.
  // Shelf v8 and the Nov 22-23 intake (Theo, Nov 23): new works whose buy link is a search.
  '1-000-places-to-see-before-you-die-schultz', '100-solution-rose', '107-days-harris', '13-hours-zuckoff',
  '15-commitments-of-conscious-leadership-dethmer', '18-and-life-on-skid-row-bach', '22-immutable-laws-of-marketing-ries', '32-yolks-ripert',
  '438-days-newbern', '7-rules-of-power-pfeffer', '99-invisible-city-mars', 'abcs-of-how-we-learn-schwartz',
  'abolish-the-family-lewis', 'abolition-geography-gilmore', 'abroad-in-japan-broad', 'acceptance-nietfeld',
  'accidental-billionaires-mezrich', 'ace-chen', 'acid-for-the-children-flea', 'adrian-newey-how-to-build-a-car-newey',
  'affluence-without-abundance-suzman', 'after-kathy-acker-kraus', 'after-steve-mickle', 'aftershocks-owusu',
  'against-bias-mollers', 'against-white-feminism-zakaria', 'age-of-cage-phipps', 'agi-chronicles-roose',
  'ai-advantage-robbins', 'ai-engineering-huyen', 'ai-native-lee', 'alabama-village-garcia',
  'alchemy-sutherland', 'algospeak-aleksic', 'ali-eig', 'alive-alive-oh-athill',
  'all-marketers-are-liars-godin', 'all-that-remains-black', 'all-the-single-ladies-traister', 'all-the-way-to-the-tigers-morris',
  'alligator-candy-kushner', 'aloha-rodeo-wolman', 'alone-with-a-book-hadley', 'am-i-overthinking-this-rial',
  'america-karlin', 'america-made-me-a-black-man-farah', 'america-s-game-maccambridge', 'american-baby-glaser',
  'american-buffalo-rinella', 'american-fire-hesse', 'american-grammar-givens', 'american-hate-sethi',
  'american-murderer-jarrow', 'american-nations-woodard', 'american-oligarchs-bernstein', 'american-philosophy-kaag',
  'american-sherlock-dawson', 'american-sickness-rosenthal', 'american-struggle-meacham', 'american-summer-kotlowitz',
  'american-whitelash-lowery', 'among-the-bros-marshall', 'amoralman-delgaudio', 'ancestor-trouble-newton',
  'and-a-bottle-of-rum-curtis', 'and-on-that-bombshell-porter', 'anglo-saxons-morris', 'anita-brookner-lee',
  'annapurna-herzog', 'another-bullshit-night-in-suck-city-flynn', 'antifragile-taleb', 'antisocial-media-vaidhyanathan',
  'apparitionists-manseau', 'apple-in-china-mcgee', 'architecture-against-architecture-graaf', 'aristocracy-american-style-isenberg',
  'around-the-way-girl-henson', 'art-of-asking-palmer', 'art-of-intrusion-mitnick', 'art-of-memoir-karr',
  'art-of-raising-a-puppy-skete', 'art-of-the-start-kawasaki', 'artful-evolution-of-hal-and-mal-s-white', 'arthur-ashe-arsenault',
  'asian-americans-in-an-anti-black-world-kim', 'assassination-vacation-vowell', 'assata-shakur', 'astor-cooper',
  'astronaut-wives-club-koppel', 'at-home-bryson', 'at-the-lightning-field-raicovich', 'atlas-obscura-foer',
  'atom-goes-to-college-munns', 'atomic-disenchantment-hogselius', 'attachments-mann', 'audacity-of-hope-obama',
  'audience-of-one-poniewozik', 'augustus-everitt', 'auschwitz-rees', 'autobiography-of-a-yogi-yogananda',
  'autobiography-of-malcolm-x-x', 'aviator-and-the-showman-shapiro', 'ayoade-on-ayoade-ayoade', 'ayoade-on-top-ayoade',
  'baby-on-the-fire-escape-phillips', 'babylon-kriwaczek', 'bachelor-nation-kaufman', 'back-of-the-napkin-roam',
  'backyard-bird-chronicles-tan', 'bad-ass-librarians-of-timbuktu-hammer', 'bad-gays-lemmey', 'bad-leadership-kellerman',
  'bad-sex-aronowitz', 'bad-therapy-shrier', 'bad-vibes-only-mcinerny', 'ballad-of-the-whiskey-robber-rubinstein',
  'banana-koeppel', 'barn-thompson', 'barry-sonnenfeld-call-your-mother-sonnenfeld', 'basic-economics-sowell',
  'basketball-and-other-things-serrano', 'battle-hymn-of-the-tiger-mother-chua', 'battle-of-versailles-givhan', 'be-here-now-dass',
  'be-useful-schwarzenegger', 'beatles-davies', 'beatles-spitz', 'beautiful-boy-sheff',
  'beautiful-country-wang', 'beautiful-evidence-tufte', 'beautiful-particulars-weinberger', 'beauty-myth-wolf',
  'because-i-said-so-jennings', 'because-internet-mcculloch', 'becoming-trader-joe-coulombe', 'before-and-laughter-carr',
  'before-the-storm-perlstein', 'before-we-were-trans-heyam', 'behavioral-economics-robbett', 'behind-the-cloud-benioff',
  'belonging-gandhi', 'beneath-a-ruthless-sun-king', 'beneficiary-scott', 'best-decisions-you-ll-ever-make-altman',
  'bettencourt-affair-sancton', 'better-not-bitter-salaam', 'bettyville-hodgman', 'between-a-rock-and-a-hard-place-ralston',
  'between-them-ford', 'between-you-and-me-norris', 'beyond-band-of-brothers-winters', 'beyond-measure-vincent',
  'beyond-the-wand-felton', 'bi-shaw', 'big-friendship-sow', 'big-game-leibovich',
  'big-wonderful-thing-harrigan', 'billion-dollar-spy-hoffman', 'bitch-is-back-editor', 'bitter-struggle-buchanan',
  'bittersweet-cain', 'black-friend-ziwe', 'black-is-the-body-bernard', 'black-lotus-abrams',
  'black-pill-reeve', 'blackout-hepola', 'blind-descent-tabor', 'blind-side-lewis',
  'blitzed-ohler', 'blood-and-ruins-overy', 'blood-libel-jesi', 'blood-moorer',
  'blood-of-emmett-till-tyson', 'blood-on-the-river-kars', 'blowout-maddow', 'blue-like-jazz-miller',
  'blue-zones-secrets-for-living-longer-buettner', 'body-songs-zimmerman', 'bomber-mafia-gladwell', 'bond-king-childs',
  'bonhoeffer-metaxas', 'book-collectors-minoui', 'book-of-atlantis-black-bonner', 'book-of-delights-gay',
  'book-of-hope-abrams', 'book-of-magic-editor', 'book-of-mormon-doctrine-and-covenants-pearl-of-saints', 'bookshop-friss',
  'boom-or-doom-thagard', 'boomerang-lewis', 'boost-hertwig', 'born-to-be-posthumous-dery',
  'born-to-be-public-mania', 'born-to-run-2-mcdougall', 'both-and-neither-lesnevich', 'botox-nation-berkowitz',
  'boys-among-men-abrams', 'brain-for-europe-mahfoud', 'brainiac-jennings', 'brat-mccarthy',
  'breaking-norman', 'brief-history-of-black-holes-smethurst', 'brief-history-of-earth-knoll', 'bright-hour-riggs',
  'bringing-up-bebe-craden', 'broad-band-evans', 'broken-horses-carlile', 'broken-road-kennedy',
  'brothers-kinzer', 'brunelleschi-s-dome-king', 'bullies-abramovich', 'bunk-young',
  'burglar-s-guide-to-the-city-manaugh', 'burn-it-down-ryan', 'burnout-society-butler', 'but-what-if-we-re-wrong-klosterman',
  'but-you-don-t-look-autistic-at-all-smith', 'buy-yourself-the-f-cking-lilies-schuster', 'by-the-fire-we-carry-nagle', 'cable-cowboy-robichaux',
  'caesars-palace-coup-indap', 'call-me-roberto-roberto-clemente-goes-to-bat-alonso', 'call-sign-chaos-mattis', 'call-the-midwife-worth',
  'camgirl-mazzei', 'cancer-journals-smith', 'cannibalism-schutt', 'capitalism-and-confinement-bohrer',
  'capitalist-realism-fisher', 'carnival-of-losses-hall', 'carry-on-warrior-melton', 'case-against-reality-hoffman',
  'case-against-the-sexual-revolution-perry', 'cash-cash', 'castaway-mountain-roy', 'casting-not-hiring-sullivan',
  'castle-on-sunset-levy', 'castles-jones', 'catching-the-tail-of-the-tiger-thondup', 'center-cannot-hold-saks',
  'certain-and-impossible-events-opper', 'change-by-design-brown', 'chaos-neill', 'charged-bazelon',
  'chasing-hillary-chozick', 'chesapeake-requiem-swift', 'chester-b-himes-jackson', 'chiffon-trenches-talley',
  'children-of-the-land-castillo', 'children-under-fire-cox', 'choose-your-captivity-cook', 'chuck-klosterman-iv-klosterman',
  'cinderella-ate-my-daughter-orenstein', 'cinemaps-degraff', 'circadian-code-panda', 'circle-and-the-sphere-gore',
  'city-of-djinns-dalrymple', 'clapton-bech', 'clean-agile-martin', 'clean-hamblin',
  'climb-boukreev', 'cloistered-coldstream', 'close-to-the-machine-ullman', 'co-creation-judson',
  'co-existence-mollick', 'cockpit-confidential-smith', 'code-name-reading', 'cold-vanish-billman',
  'collective-cure-wang', 'college-girl-missing-cohen', 'color-and-light-gurney', 'comfort-food-diaries-nunn',
  'communist-manifesto-marx', 'como-hacer-que-te-pasen-cosas-buenas-estape', 'company-of-one-jarvis', 'confidence-game-konnikova',
  'confidence-men-fox', 'connect-bradford', 'conquistador-conquistador-conquistador-levy', 'consequence-fair',
  'conspiracy-holiday', 'constructing-a-nervous-system-jefferson', 'contact-high-tobak', 'contrarian-s-guide-to-leadership-sample',
  'conversation-ernaux', 'conversations-on-love-lunn', 'cooked-pollan', 'cool-town-hale',
  'cork-dork-bosker', 'countdown-battle-of-the-bulge-weiss', 'counterpoint-kennicott', 'counting-the-cost-duggar',
  'country-driving-hessler', 'country-of-the-blind-leland', 'creative-selection-kocienda', 'crime-without-a-name-pitner',
  'crisis-in-the-red-zone-preston', 'critical-theory-in-revolt-sebastian', 'crossing-the-rubicon-danner', 'crossing-the-wine-dark-sea-wilson',
  'cruelty-is-the-point-serwer', 'crusades-asbridge', 'crux-guerrero', 'cue-the-sun-nussbaum',
  'cult-of-the-dead-cow-menn', 'cult-of-we-brown', 'cultish-montell', 'd-day-beevor',
  'dadland-carew', 'dancing-man-santopietro', 'dancing-wu-li-masters-zukav', 'danse-macabre-king',
  'dare-not-linger-mandela', 'dark-net-bartlett', 'dark-queens-puhak', 'dark-towers-enrich',
  'dark-wire-cox', 'darwin-comes-to-town-schilthuizen', 'darwin-economy-frank', 'data-detective-harford',
  'daughters-diplomats-and-death-gourley', 'davos-man-goodman', 'day-the-world-came-to-town-defede', 'dead-mountain-eichar',
  'dear-denise-mcnair', 'dear-dolly-alderton', 'dear-friend-from-my-life-i-write-to-li', 'dear-ijeawele-or-a-feminist-manifesto-in-fifteen-adichie',
  'dear-reddit-am-i-the-asshole-reagle', 'dear-writer-smith', 'death-by-black-hole-tyson', 'death-in-yellowstone-whittlesey',
  'death-of-wcw-reynolds', 'debt-trap-mitchell', 'deepest-south-of-all-grant', 'deepest-well-harris',
  'defectors-ramos', 'defiant-hope-lubinska', 'deficit-myth-kelton', 'delivered-from-distraction-hallowell',
  'demand-side-sales-101-moesta', 'department-of-fate-maddow', 'desert-flower-dirie', 'desert-notebooks-ehrenreich',
  'destiny-and-power-meacham', 'destruction-of-documents-whelan', 'developing-the-leader-within-you-maxwell', 'devil-s-bargain-green',
  'dhandho-investor-pabrai', 'dinner-for-vampires-lenz', 'dinosaurs-rediscovered-benton', 'dirt-buford',
  'divergent-mind-nerenberg', 'diving-bell-and-the-butterfly-bauby', 'do-i-make-myself-clear-evans', 'docile-don-anastasia',
  'doctor-i-ve-found-a-lump-smith', 'doing-harm-dusenbery', 'don-t-know-much-about-history-davis', 'don-t-let-s-go-to-the-dogs-fuller',
  'don-t-sleep-there-are-snakes-everett', 'don-t-suck-don-t-die-hersh', 'donnie-brasco-pistone', 'dream-about-lightning-bugs-folds',
  'dreaming-in-code-rosenberg', 'dreaming-the-beatles-sheffield', 'drive-thru-dreams-chandler', 'dust-object-lessons-marder',
  'dylan-goes-electric-newport-seeger-dylan-and-the-wald', 'e-mc2-korpe', 'easily-slip-into-another-world-threadgill', 'easternization-rachman',
  'eat-a-peach-ulla', 'ecocivilization-lent', 'economics-in-one-lesson-hazlitt', 'education-of-an-idealist-power',
  'einstein-isaacson', 'ejaculate-responsibly-blair', 'el-ojo-del-fotografo-freeman', 'eleanor-and-hick-quinn',
  'eleanor-roosevelt-volume-3-cook', 'elegy-for-mary-turner-williams', 'elements-of-marie-curie-sobel', 'elephant-complex-gimlette',
  'elephant-in-the-room-tomlinson', 'elizabeth-starkey', 'elizabeth-the-queen-smith', 'elizabethan-globalism-dimmock',
  'eloquent-rage-cooper', 'emergence-johnson', 'empathy-exams-jamison', 'emperor-of-rome-beard',
  'emperor-s-new-mind-concerning-computers-minds-and-gardner', 'empire-and-the-five-kings-levy', 'empires-of-eve-groen', 'empty-mansions-dedman',
  'enchanter-s-wand-vasudevan', 'end-of-faith-harris', 'end-of-your-life-book-club-schwalbe', 'endless-tryout-kang',
  'endurance-alexander', 'enemy-of-all-mankind-johnson', 'energy-bus-blanchard', 'enigma-girls-fleming',
  'envisioning-information-tufte', 'epic-continent-jubber', 'epic-fail-gorham', 'erasing-history-stanley',
  'escape-jessop', 'everlasting-man-chesterton', 'every-good-endeavor-keller', 'everyone-who-is-gone-is-here-blitzer',
  'everything-bad-is-good-for-you-johnson', 'everything-is-obvious-watts', 'everything-is-tuberculosis-green', 'everything-man-redmond',
  'exit-interview-coulter', 'explorers-of-the-stones-solkinson', 'extraordinary-insects-thygeson', 'extreme-ownership-willink',
  'extremely-online-lorenz', 'eyes-on-the-street-kanigel', 'facing-the-child-thakor', 'facing-the-mountain-brown',
  'family-in-six-tones-cao', 'family-of-spies-kuehn', 'famous-father-girl-bernstein', 'fancy-bear-goes-phishing-shapiro',
  'farewell-to-the-east-end-worth', 'fargo-rock-city-klosterman', 'fascism-albright', 'fatal-vision-mcginniss',
  'fate-is-the-hunter-gann', 'father-of-lions-callaghan', 'fdr-smith', 'feast-in-every-sense-ackerman',
  'female-brain-brizendine', 'feminism-for-the-99-arruzza', 'feminism-is-for-everybody-hooks', 'fetishized-yu',
  'fever-in-the-heartland-egan', 'field-guide-to-getting-lost-solnit', 'field-guide-to-urban-economics-turner', 'fifth-discipline-senge',
  'fight-game-in-black-and-white-scott', 'fight-oligarchy-sanders', 'fighters-chivers', 'first-collection-of-criticism-by-a-living-female-hopper',
  'first-kennedys-thompson', 'first-thomas', 'fish-that-ate-the-whale-cohen', 'fix-the-system-not-the-women-bates',
  'flick-lister', 'flight-of-the-diamond-smugglers-frank', 'flyboys-bradley', 'flying-blind-robison',
  'food-emancipation-salatin', 'food-rules-pollan', 'for-god-country-and-coca-cola-pendergrast', 'forbidden-fruit-cale',
  'forensics-mcdermid', 'forest-euphoria-kaishian', 'founding-sales-kazanjy', 'four-lost-cities-newitz',
  'four-seasons-in-rome-doerr', 'fourth-turning-strauss', 'franklin-d-roosevelt-dallek', 'freedom-is-a-constant-struggle-davis',
  'freedom-under-grace-prevost', 'freezing-order-browder', 'friday-afternoon-club-dunne', 'friends-of-the-devil-pappademas',
  'from-here-to-eternity-doughty', 'from-here-to-the-great-unknown-presley', 'from-protest-to-politics-gadsden', 'from-start-up-to-grown-up-cohn',
  'fruit-punch-allen', 'fry-chronicles-fry', 'fulfillment-macgillis', 'full-disclosure-daniels',
  'future-of-geography-marshall', 'fuzz-roach', 'gabrielle-chanel-arzalluz', 'gales-of-november-bacon',
  'gang-leader-for-a-day-venkatesh', 'garden-bate', 'general-library-kosnik', 'generals-at-the-gates-paley',
  'generation-kill-wright', 'genius-makers-metz', 'genius-under-the-table-yelchin', 'gentle-and-lowly-ortlund',
  'get-out-of-your-head-allen', 'get-the-picture-bosker', 'getting-stoned-with-savages-troost', 'ghost-of-the-innocent-man-rachlin',
  'ghost-soldiers-sides', 'ghosting-the-news-sullivan', 'ghostland-dickey', 'ghosts-in-the-schoolyard-ewing',
  'gifs-beale', 'gift-from-darkness-ibrahim', 'gift-from-the-sea-lindbergh', 'gift-of-therapy-yalom',
  'gifts-of-imperfection-brown', 'gigolos-lieberman', 'girl-in-the-dark-lyndsey', 'girl-named-zippy-kimmel',
  'girl-with-seven-names-lee', 'girls-of-atomic-city-kiernan', 'girls-play-dead-percy', 'glitter-everywhere-where-it-came-from-where-it-barton',
  'glitter-up-the-dark-geffen', 'global-casino-pettifor', 'gloria-steinem-house', 'god-ai-walsh',
  'god-in-the-dock-lewis', 'god-s-problem-ehrman', 'god-save-the-queens-iandoli', 'godel-escher-bach-hofstadter',
  'godel-s-proof-nagel', 'godfather-notebook-coppola', 'good-american-family-maraniss', 'good-girls-faleiro',
  'good-movies-as-old-books-stevens', 'good-neighbor-king', 'good-provider-is-one-who-leaves-deparle', 'good-to-go-aschwanden',
  'google-story-vise', 'gospel-comes-with-a-house-key-butterfield', 'gravity-and-grace-weil', 'great-at-work-hansen',
  'great-derangement-ghosh', 'great-dissenter-canellos', 'great-influenza-barry', 'great-irish-famine-bensimon',
  'great-road-fischer', 'great-work-of-your-life-cope', 'greatest-show-on-earth-dawkins', 'grizzly-in-the-driveway-chaney',
  'grown-woman-talk-d', 'habitat-liess', 'hacking-marketing-brinker', 'halfway-home-miller',
  'handful-of-arrows-gainza', 'hanged-mary-surratt-and-the-plot-to-assassinate-miller', 'happier-shahar', 'hard-choices-chalfant',
  'hard-rain-gaillard', 'harder-i-fight-the-more-i-love-you-case', 'haunted-present-eilenberger', 'having-and-being-had-biss',
  'hawking-farmelo', 'heart-berries-mailhot', 'heart-that-works-delaney', 'heartland-hoganson',
  'heat-will-kill-you-first-goodell', 'heaven-and-hell-ehrman', 'heavier-than-heaven-cross', 'hell-s-half-acre-jonusas',
  'hell-s-princess-schechter', 'helter-skelter-bugliosi', 'henry-v-jones', 'here-after-lin',
  'here-for-canada-harper', 'here-we-are-shahani', 'hey-hun-paulson', 'hi-honey-i-m-homo-baume',
  'hidden-valley-road-kolker', 'higher-call-makos', 'himalaya-pao', 'history-matters-mccullough',
  'history-of-we-smith', 'hitman-hart', 'hoax-stelter', 'hollywood-s-eve-anolik',
  'home-work-edwards', 'homelands-corchado', 'homer-s-odyssey-cooper', 'homo-deus-harari',
  'homo-terminus-greene', 'honest-truth-about-dishonesty-ariely', 'horror-stories-phair', 'hour-strikes-thomas',
  'house-of-hidden-meanings-rupaul', 'house-of-my-mother-franke', 'house-of-sticks-tran', 'how-brands-grow-sharp',
  'how-bright-the-path-grows-chatelain', 'how-children-succeed-tough', 'how-did-you-get-this-number-crosley', 'how-far-the-light-reaches-imbler',
  'how-google-works-schmidt', 'how-innovation-works-ridley', 'how-music-can-save-the-world-shapiro', 'how-population-falls-dorling',
  'how-starbucks-saved-my-life-gill', 'how-the-mind-works-pinker', 'how-to-be-a-good-creature-a-memoir-montgomery', 'how-to-be-an-antiracist-kendi',
  'how-to-change-course-durand', 'how-to-do-nothing-odell', 'how-to-live-free-in-a-dangerous-world-lawson', 'how-to-manage-your-home-without-losing-your-white',
  'how-to-read-now-castillo', 'how-to-survive-a-murder-investigation-townsend', 'how-to-talk-so-kids-will-listen-and-faber', 'how-to-talk-so-little-kids-will-listen-faber',
  'how-to-write-one-song-tweedy', 'how-we-decide-lehrer', 'how-westminster-works-and-why-it-doesn-t-dunt', 'human-advantage-utley',
  'human-cosmos-marchant', 'humans-of-new-york-stanton', 'hunger-makes-me-a-modern-girl-brownstein', 'hurts-so-good-cowart',
  'hymn-to-life-pelicot', 'i-alone-can-fix-it-leonnig', 'i-am-ozzy-ayres', 'i-don-t-want-to-die-poor-arceneaux',
  'i-got-a-monster-woods', 'i-hate-you-don-t-leave-me-kreisman', 'i-know-you-got-soul-clarkson', 'i-like-to-watch-nussbaum',
  'i-ll-be-gone-in-the-dark-mcnamara', 'i-m-afraid-of-men-shraya', 'i-overcame-my-autism-and-all-i-got-kurchak', 'i-regret-i-am-able-to-attend-martin',
  'i-sold-alice-cooper-s-andy-warhol-polsky', 'i-want-you-to-know-we-re-still-foer', 'icepick-surgeon-kean', 'idea-man-allen',
  'ideal-team-player-lencioni', 'idealized-brain-kirchhoff', 'if-i-had-known-then-liss', 'if-you-ask-me-white',
  'if-you-can-t-take-the-heat-deruiter', 'if-you-lived-here-you-d-be-home-ingraham', 'immortal-game-shenk', 'immune-dettmer',
  'impeachers-wineapple', 'imperfect-city-goldberger', 'in-my-time-of-dying-junger', 'in-order-to-live-park',
  'in-pieces-field', 'in-the-country-of-women-straight', 'ina-may-s-guide-to-childbirth-gaskin', 'indianapolis-vincent',
  'indifferent-stars-above-brown', 'inheritance-of-rome-wickham', 'inkblots-searls', 'inner-city-pressure-hancox',
  'inside-paragraphs-highsmith', 'inside-studio-54-fleischman', 'intangibles-paumgarten', 'intimacy-idiot-oliver',
  'intimations-smith', 'into-the-raging-sea-slade', 'inventing-latinos-gomez', 'invisible-doctrine-monbiot',
  'irreversible-damage-shrier', 'is-a-river-alive-macfarlane', 'island-of-the-lost-druett', 'isolation-artist-keyes',
  'it-came-from-the-closet-vallese', 'it-s-what-i-do-addario', 'jane-austen-s-bookshelf-romney', 'jazz-of-physics-alexander',
  'jealousy-haas', 'jerome-robbins-by-himself-robbins', 'jews-don-t-count-baddiel', 'jimmy-the-gent-destefano',
  'joan-of-arc-castor', 'joe-gould-s-teeth-lepore', 'johnstown-flood-mccullough', 'journals-cobain',
  'journeys-of-trees-george', 'joy-of-living-mingyur', 'joyful-recollections-of-trauma-scheer', 'junglekeeper-rosolie',
  'just-as-i-am-tyson', 'just-keep-buying-maggiulli', 'just-my-type-garfield', 'just-us-rankine',
  'kathy-sierra-s-book-badass-sierra', 'katrina-rivlin', 'keeping-on-keeping-on-bennett', 'kennedy-s-avenger-abrams',
  'kill-all-normies-nagle', 'kill-em-and-leave-mcbride', 'killing-jesus-reilly', 'killing-lincoln-reilly',
  'killing-reagan-reilly', 'kingdom-the-power-and-the-glory-alberta', 'kissing-bug-hernandez', 'kleptopia-burgis',
  'know-it-all-jacobs', 'knowing-god-packer', 'kookooland-norris', 'koshersoul-twitty',
  'l-appart-lebovitz', 'lab-rats-lyons', 'labyrinth-of-ice-levy', 'lady-almina-and-the-real-downton-abbey-the-carnarvon',
  'lady-insurrectionists-cox', 'lady-justice-lithwick', 'lady-killers-telfer', 'landmarks-macfarlane',
  'landslide-wolff', 'last-best-hope-packer', 'last-call-green', 'last-cowboys-branch',
  'last-fire-season-martin', 'last-folk-hero-pearlman', 'last-kings-of-shanghai-kaufman', 'last-million-nasaw',
  'last-seen-giesberg', 'last-stand-philbrick', 'last-words-hendra', 'later-lisicky',
  'latter-days-freeman', 'law-of-the-sublime-greene', 'leadership-challenge-how-to-make-extraordinary-things-happen-kouzes', 'leadership-goodwin',
  'leaving-isn-t-the-hardest-thing-hough', 'left-on-tenth-ephron', 'leg-marshall', 'legendary-children-fitzgerald',
  'lesbian-love-story-possanza', 'lessons-from-the-edge-yovanovitch', 'let-s-go-so-we-can-get-back-tweedy', 'let-the-record-show-schulman',
  'let-them-lead-bacon', 'let-this-radicalize-you-hayes', 'letter-to-a-future-lover-monson', 'letters-to-the-church-chan',
  'lies-that-chelsea-handler-told-me-handler', 'life-after-power-cohen', 'life-in-five-senses-rubin', 'life-in-parts-cranston',
  'life-of-a-klansman-ball', 'lifeform-slate', 'light-of-days-batalion', 'like-a-mother-a-feminist-journey-through-the-garbes',
  'like-a-mother-garbes', 'lincoln-donald', 'listen-to-the-language-of-the-trees-kelley', 'literary-witches-kitaiskaia',
  'literature-class-berkeley-1980-cortazar', 'little-bosses-everywhere-read', 'live-from-new-york-shales', 'lone-survivor-robinson',
  'loneliest-americans-kang', 'lonely-city-laing', 'look-of-the-book-mendelsund', 'looking-to-get-lost-guralnick',
  'lost-and-found-schulz', 'lost-continent-bryson', 'lost-girls-kolker', 'lost-painting-harr',
  'lost-to-the-west-brownworth', 'lost-world-of-genesis-one-walton', 'lost-years-of-joseph-mitchell-schomburg', 'loud-afualo',
  'louisa-thomas', 'lucky-bastard-buck', 'luxury-strategy-kapferer', 'm-train-smith',
  'machine-and-the-microchip-koc', 'machines-in-our-minds-halpern', 'madame-fourcade-s-secret-war-olson', 'madame-president-cooper',
  'madonna-gabriel', 'madonnaland-simone', 'magical-realism-villarreal', 'magical-thinking-burroughs',
  'make-me-well-tulleken', 'making-a-killing-feinstein', 'making-a-scene-wu', 'making-of-prince-of-persia-mechner',
  'male-gazed-betancourt', 'man-from-the-train-james', 'man-who-could-move-clouds-contreras', 'man-who-loved-books-too-much-bartlett',
  'manhunt-swanson', 'map-of-future-ruins-markham', 'map-that-changed-the-world-winchester', 'marching-powder-young',
  'marriage-a-history-coontz', 'marriage-book-grunwald', 'maskiner-som-tenker-strumke', 'mass-supervision-schiraldi',
  'master-and-his-emissary-mcgilchrist', 'mastering-leadership-anderson', 'matter-of-motherhood-plemons', 'maybe-we-ll-make-it-price',
  'mayor-of-mogadishu-harding', 'meander-spiral-explode-alison', 'meaning-of-mariah-carey-davis', 'meaning-of-marriage-keller',
  'meet-me-in-the-bathroom-goodman', 'memorial-drive-trethewey', 'memory-s-last-breath-saunders', 'memphis-rent-party-gordon',
  'men-have-called-her-crazy-tendler', 'men-who-hate-women-bates', 'men-who-stare-at-goats-ronson', 'merchants-of-doubt-oreskes',
  'mexikid-martin', 'midnight-assassin-hollandsworth', 'midnight-s-furies-hajari', 'millennium-holland',
  'mindhunter-douglas', 'miracle-in-the-andes-rause', 'miracles-lewis', 'mirage-factory-krist',
  'misquoting-jesus-ehrman', 'missoula-krakauer', 'molecule-of-more-long', 'mona-khan',
  'monuments-men-edsel', 'moral-animal-wright', 'moral-landscape-harris', 'moral-revolution-bregman',
  'mosquito-winegard', 'most-beautiful-thing-yang', 'most-dangerous-man-in-america-minutaglio', 'most-fun-thing-beachy',
  'most-remarkable-creature-meiburg', 'most-remarkable-insect-migrants-hawkes', 'mother-of-all-questions-solnit', 'mother-tongue-bryson',
  'mothercare-tillman', 'ms-13-dudley', 'muhammad-najem-war-reporter-najem', 'murder-of-the-century-collins',
  'murderland-fraser', 'mutations-mcpheeters', 'mwf-seeking-bff-bertsche', 'my-beloved-monster-carr',
  'my-broken-language-alegr', 'my-dark-places-ellroy', 'my-friend-anna-williams', 'my-friend-leonard-frey',
  'my-life-my-love-my-legacy-king', 'my-life-on-the-road-steinem', 'my-marathon-shorter', 'my-name-is-barbra-streisand',
  'my-next-breath-renner', 'my-own-devices-dessa', 'my-story-smart', 'nabokov-s-favorite-word-is-mauve-blatt',
  'naked-economics-wheelan', 'names-for-light-myint', 'napalm-and-silly-putty-carlin', 'national-team-murray',
  'native-kashua', 'natural-mother-of-the-child-belc', 'neil-patrick-harris-harris', 'nein-a-manifesto-jarosinksi',
  'neon-girls-worley', 'network-propaganda-benkler', 'neuroscience-and-philosophy-ii-armstrong', 'new-cold-wars-sanger',
  'new-faces-of-fascism-traverso', 'new-fascist-body-herzog', 'new-odyssey-kingsley', 'new-tsar-myers',
  'newlyweds-choksi', 'night-letters-qazizai', 'night-rooms-nutt', 'nine-toobin',
  'nineties-klosterman', 'no-fault-mlotek', 'no-hard-feelings-fosslien', 'nobody-s-looking-at-you-malcolm',
  'nobody-wants-your-sh-t-condo', 'nomad-century-vince', 'nonbinary-orridge', 'not-a-disease-satel',
  'not-my-father-s-son-cumming', 'notes-from-a-small-island-bryson', 'notes-from-a-young-black-chef-onwuachi', 'notes-from-an-evangelical-reject-tisby',
  'notes-of-a-radical-son-jackson', 'notes-on-a-silencing-crawford', 'notes-on-grief-adichie', 'nothing-random-feldman',
  'number-go-up-faux', 'objects-of-desire-paul', 'obviously-awesome-dunford', 'odd-girl-out-james',
  'official-book-club-selection-griffin', 'ogilvy-on-advertising-ogilvy', 'oh-crap-potty-training-glowacki', 'on-freedom-nelson',
  'on-freedom-snyder', 'on-juneteenth-reed', 'on-minimalism-brien', 'on-the-other-side-of-freedom-mckesson',
  'on-trails-moor', 'on-tyranny-snyder', 'on-ugliness-eco', 'once-i-was-you-hinojosa',
  'one-day-weingarten', 'one-life-rapinoe', 'one-minute-manager-blanchard', 'one-of-us-seierstad',
  'one-person-no-vote-anderson', 'one-summer-bryson', 'one-two-three-more-levitt', 'one-world-schoolhouse-khan',
  'only-rule-is-it-has-to-work-lindbergh', 'open-book-leary', 'operating-instructions-lamott', 'oregon-trail-buck',
  'organization-of-human-experience-tomasello', 'origin-of-the-family-private-property-and-the-engels', 'origin-raff', 'other-end-of-the-leash-mcconnell',
  'other-olympians-waters', 'our-america-arnold', 'our-diaries-ourselves-rubiner', 'our-magnificent-bastard-tongue-mcwhorter',
  'our-planetary-condition-hanusch', 'out-of-sheer-rage-dyer', 'overdressed-cline', 'owned-dimaggio',
  'pacific-ambrose', 'packing-my-library-manguel', 'palestine-explained-for-everyone-sanbar', 'palestine-laboratory-loewenstein',
  'papyrus-vallejo', 'paris-to-the-moon-gopnik', 'parkland-cullen', 'party-of-one-holmes',
  'pastoral-song-rebanks', 'pathogenesis-kennedy', 'pattern-language-alexander', 'paved-paradise-grabar',
  'pen-garfield', 'peopleware-demarco', 'perfect-victims-kurd', 'personality-brokers-emre',
  'phantom-mind-jalal', 'philosophers-under-the-bodhi-tree-oldmeadow', 'philosophy-craig', 'philosophy-of-biophysics-ladyman',
  'physical-education-johnston', 'pictures-at-a-revolution-harris', 'piece-of-cake-brown', 'pit-bull-dickey',
  'place-of-my-own-pollan', 'places-and-names-ackerman', 'plato-and-a-platypus-walk-into-a-bar-klein', 'play-nice-schreier',
  'playing-changes-chinen', 'plaza-satow', 'poet-warrior-harjo', 'political-sign-object-lessons-carroll',
  'polygamist-s-daughter-lebaron', 'portable-atheist-hitchens', 'portable-nietzsche-kaufmann', 'possession-thompson',
  'possible-side-effects-burroughs', 'potlikker-papers-edge', 'power-law-strategy-hardy', 'power-of-lines-fernandez',
  'power-of-regret-pink', 'powerful-mccord', 'powers-and-thrones-jones', 'pregnant-girl-lewis',
  'premonition-lewis', 'prequel-maddow', 'presentation-secrets-of-steve-jobs-gallo', 'presentation-zen-reynolds',
  'presidents-and-black-america-kimberley', 'press-reset-schreier', 'price-of-mercy-almanza', 'price-you-pay-for-college-lieber',
  'priceless-wittman', 'prison-letters-of-nelson-mandela-mandela', 'private-diary-of-pope-francis-francis', 'privileged-poor-jack',
  'problem-of-personhood-siraganian', 'prodigal-god-keller', 'product-led-organization-experience', 'protecting-the-internet-s-core-sukumar',
  'psychopath-test-ronson', 'purity-myth-valenti', 'purple-cow-godin', 'pursuit-of-holiness-bridges',
  'putting-it-together-lapine', 'puzzler-jacobs', 'qbq-the-question-behind-the-question-miller', 'qualcomm-equation-mock',
  'queens-of-code-buckholtz', 'queer-film-guide-turner', 'quietly-hostile-irby', 'quirkology-wiseman',
  'rabid-wasik', 'race-against-time-mitchell', 'radical-candor-scott', 'ramble-book-buxton',
  'raw-dog-loftus', 'read-people-like-a-book-king', 'reading-like-a-writer-prose', 'reading-while-black-mccaulley',
  'real-lolita-weinman', 'real-men-don-t-sing-mccracken', 'reason-for-god-keller', 'rebel-girl-hanna',
  'rebel-straten', 'red-and-the-blue-kornacki', 'red-hook-dimatteo', 'red-notice-browder',
  'red-paint-lapointe', 'red-queen-ridley', 'red-triangle-bhloscaidh', 'red-web-soldatov',
  'redemption-wright', 'reflections-on-the-psalms-lewis', 'refugee-high-fishman', 'relational-energy-cameron',
  'relational-mind-kyselo', 'remote-hansson', 'rental-person-who-does-nothing-turvill', 'republic-of-shame-hogan',
  'residence-brower', 'resister-saque', 'revolt-of-the-public-and-the-crisis-of-gurri', 'revolting-prostitutes-mac',
  'revolution-paul', 'revolutionary-schiff', 'riches-of-this-land-tankersley', 'right-call-jenkins',
  'ringmaster-riesman', 'rise-and-fall-of-the-dinosaurs-brusatte', 'rise-and-reign-of-the-mammals-brusatte', 'river-of-the-gods-millard',
  'road-to-little-dribbling-bryson', 'road-to-surrender-thomas', 'roadside-americans-reid', 'robert-e-lee-and-me-seidule',
  'robot-and-the-gardener-sharma', 'rocket-men-kurson', 'rogue-heroes-macintyre', 'roll-the-calls-emanuel',
  'rome-s-age-of-revolution-whitmarsh', 'romney-coppins', 'rootless-elysium-taseer', 'round-ireland-with-a-fridge-hawks',
  'run-towards-the-danger-polley', 'runaway-keane', 'running-ground-thompson', 'running-with-scissors-burroughs',
  'running-with-sherman-mcdougall', 'running-with-the-kenyans-finn', 'rust-belt-femme-jolie', 'rust-goldbach',
  'safe-and-sound-stardust', 'salmon-p-chase-stahr', 'salt-kurlansky', 'salt-path-winn',
  'salt-sugar-fat-moss', 'same-kind-of-different-as-me-hall', 'sandworm-greenberg', 'savage-inequalities-kozol',
  'saving-time-odell', 'scenes-from-my-life-williams', 'scent-of-jasmine-ameri', 'score-nguyen',
  'score-takes-care-of-itself-walsh', 'se-questo-e-un-uomo-levi', 'sea-level-rise-pilkey', 'season-richardson',
  'second-sex-beauvoir', 'second-skin-fedorova', 'secondhand-time-alexievich', 'secret-history-of-home-economics-dreilinger',
  'secret-history-of-the-mongol-queens-weatherford', 'secret-inquisition-kertzer', 'secret-life-of-groceries-lorr', 'secret-lives-of-booksellers-and-librarians-patterson',
  'secret-of-life-markel', 'secret-race-hamilton', 'seeing-ghosts-chow', 'seeing-is-forgetting-the-name-of-the-thing-weschler',
  'seer-griffin', 'self-sabotage-self', 'selfishness-of-others-dombek', 'selling-the-dream-kawasaki',
  'sellout-ozzi', 'separation-of-church-and-hate-fugelsang', 'serviceberry-kimmerer', 'set-boundaries-find-peace-tawwab',
  'setting-the-table-meyer', 'seven-brief-lessons-on-physics-rovelli', 'seven-days-in-the-art-world-thornton', 'seven-fallen-feathers-talaga',
  'seven-good-years-keret', 'sex-god-bell', 'sexual-citizens-hirsch', 'shadow-and-the-flame-mcauley',
  'shadows-of-the-workhouse-worth', 'shakespeare-dench', 'shakespeare-leistra', 'shaking-the-gates-of-hell-archibald',
  'shameless-weber', 'shanghai-free-taxi-langfitt', 'shark-s-fin-and-sichuan-pepper-dunlop', 'sharp-dean',
  'shattered-allen', 'she-begat-this-morgan', 'she-said-kantor', 'she-wolves-castor',
  'shifts-kernighan', 'shock-and-awe-reynolds', 'shooting-midnight-cowboy-frankel', 'shortest-history-of-germany-hawes',
  'showdown-haygood', 'showman-shuster', 'simpsons-and-their-mathematical-secrets-singh', 'sin-bravely-rowe',
  'sin-in-the-second-city-abbott', 'singing-army-ruehl', 'singing-like-germans-thurman', 'sissy-tobia',
  'sisters-in-hate-darby', 'sisters-in-law-hirshman', 'sisters-of-the-war-abouzeid', 'six-math-essentials-tao',
  'skincare-hirons', 'sleepers-carcaterra', 'sleeping-beauties-byrne', 'sleepwalk-with-me-and-other-painfully-true-stories-birbiglia',
  'small-animals-brooks', 'small-data-lindstrom', 'small-fry-jobs', 'small-sacrifices-rule',
  'smarter-than-us-barss', 'smoke-gets-in-your-eyes-and-other-lessons-doughty', 'snakehead-keefe', 'so-you-ve-been-publicly-shamed-ronson',
  'sociopath-gagne', 'sociopath-next-door-stout', 'socrates-express-weiner', 'soldier-spy-riebling',
  'solitary-woodfox', 'solito-zamora', 'somebody-s-daughter-ford', 'sometimes-i-trip-on-how-happy-we-could-perkins',
  'somewhere-sisters-hayasaki', 'song-of-the-cell-mukherjee', 'song-so-wild-and-blue-lisicky', 'sooner-safer-happier-smart',
  'sorry-we-re-funny-nesteroff', 'soul-of-america-meacham', 'soulless-derogatis', 'sound-of-gravel-wariner',
  'sounds-fake-but-okay-costello', 'soundtracks-acuff', 'source-of-self-regard-morrison', 'southernization-of-america-tucker',
  'spark-ratey', 'speak-okinawa-brina', 'spectacle-newkirk', 'speechwriter-swaim',
  'speed-of-sound-dolby', 'spiders-on-the-ceiling-nicholson', 'spirit-catches-you-and-you-fall-down-fadiman', 'spotify-teardown-eriksson',
  'sprawl-diamond', 'spying-on-the-south-horwitz', 'staff-engineer-s-path-reilly', 'stanton-stahr',
  'starry-messenger-tyson', 'start-small-stay-small-walling', 'state-must-provide-harris', 'state-of-affairs-perel',
  'stealing-the-show-press', 'stolen-life-dugard', 'stories-i-only-tell-my-friends-lowe', 'storm-in-a-teacup-czerski',
  'story-mckee', 'story-of-more-jahren', 'story-of-my-life-keller', 'storytelling-animal-gottschall',
  'strange-case-of-dr-couney-raffel', 'stranger-beside-me-rule', 'strong-female-character-brady', 'strong-towns-marohn',
  'stuff-white-people-like-lander', 'stuff-you-should-know-bryant', 'subjective-realities-house', 'submersion-mathias',
  'subtle-art-of-not-giving-a-f-ck-manson', 'successor-fishman', 'sum-of-us-mcghee', 'sunshine-state-gerard',
  'super-pumped-isaac', 'supreme-glamour-bego', 'survival-math-jackson', 'surviving-to-drive-steiner',
  'swans-of-harlem-valby', 'take-my-word-for-it-giggetts', 'tale-of-the-dueling-neurosurgeons-kean', 'taste-for-poison-bradbury',
  'taste-makers-sen', 'taste-tucci', 'teaching-a-stone-to-talk-dillard', 'team-topologies-skelton',
  'tears-of-things-rohr', 'technological-republic-karp', 'ted-hughes-bate', 'teeth-otto',
  'television-is-the-new-television-wolff', 'ten-lessons-for-a-post-pandemic-world-zakaria', 'terror-in-the-city-of-champions-stanton', 'terry-jones-medieval-lives-jones',
  'text-me-when-you-get-home-schaefer', 'that-will-never-work-randolph', 'theory-of-everything-else-schreiber', 'theory-of-fun-for-game-design-koster',
  'there-is-no-ethan-akbari', 'there-s-always-this-year-abdurraqib', 'there-will-be-no-miracles-here-gerald', 'they-called-me-a-lioness-tamimi',
  'they-can-t-kill-us-until-they-kill-abdurraqib', 'they-will-have-to-die-now-verini', 'thick-cottom', 'thicker-than-water-washington',
  'thin-places-kisner', 'things-become-other-things-mod', 'thinking-about-it-only-makes-it-worse-and-mitchell', 'third-plate-barber',
  'third-reich-in-power-evans', 'this-country-mahdavian', 'this-cursed-beautiful-land-gershkovich', 'this-is-for-everyone-lee',
  'this-is-one-way-to-dance-shah', 'this-is-what-it-sounds-like-rogers', 'this-land-is-our-land-mehta', 'those-guys-have-all-the-fun-shales',
  'thousand-naked-strangers-newbern', 'thousand-times-you-lose-your-treasure-nguyen', 'three-mothers-tubbs', 'thunder-below-fluckey',
  'tidal-wave-makos', 'tidy-first-beck', 'time-lords-marcus', 'timeless-way-of-building-alexander',
  'tis-mccourt', 'tomboyland-faliveno', 'tomorrow-is-yesterday-agha', 'too-fat-too-slutty-too-loud-petersen',
  'too-much-and-never-enough-trump', 'trading-in-the-zone-douglas', 'trading-truth-athanasiou', 'trailblazer-benioff',
  'transforming-space-over-time-boritt', 'transgender-history-stryker', 'transparency-society-han', 'traveling-mercies-lamott',
  'travels-in-siberia-frazier', 'travels-with-herodotus-kapuscinski', 'trayvon-generation-alexander', 'treasure-principle-alcorn',
  'trial-of-lizzie-borden-robertson', 'tribes-godin', 'trouble-boys-mehr', 'troublemaker-remini',
  'trust-the-plan-sommer', 'turn-right-at-machu-picchu-adams', 'twelve-years-a-slave-northup', 'twilight-director-s-notebook-hardwicke',
  'twilight-of-the-idols-strong', 'two-treatises-of-government-locke', 'tyranny-of-merit-sandel', 'uganda-be-kidding-me-handler',
  'ultra-processed-people-tulleken', 'ultramarathon-man-karnazes', 'una-realta-separata-castaneda', 'unbearable-lightness-rossi',
  'unclaimed-prickett', 'uncommon-measure-hodges', 'uncultured-young', 'undeniable-nye',
  'underbug-margonelli', 'underground-hunt', 'unexampled-courage-gergel', 'unexpected-life-steinem',
  'unfamiliar-fishes-vowell', 'uninvited-terkeurst', 'unlikeable-female-characters-bogutskaya', 'unmask-alice-emerson',
  'unoffendable-hansen', 'unorthodox-feldman', 'unpunctuated-death-threats-bray', 'unreasonable-hospitality-guidara',
  'unscripted-stewart', 'unseen-realm-heiser', 'unspeakable-acts-editor', 'unthinkable-crime-nanos',
  'until-proven-safe-manaugh', 'untranslatable-vergnaud', 'up-all-night-napoli', 'up-in-the-air-smith',
  'upheaval-diamond', 'urban-forests-jonnes', 'vacationland-hodgman', 'vagabond-curry',
  'vanderbilt-cooper', 'vanishing-family-kolker', 'vanishing-velazquez-cumming', 'vectors-richardson',
  'very-short-history-of-the-israel-palestine-conflict-pappe', 'vesper-flights-macdonald', 'violinist-s-thumb-kean', 'visual-explanations-tufte',
  'wagnerism-ross', 'waiter-rant-waiter', 'waiting-to-be-heard-knox', 'walkable-city-speck',
  'walls-of-time-rowan', 'want-me-flory', 'wanting-burgis', 'war-junger',
  'war-of-art-butler', 'wax-pack-balukjian', 'way-of-the-hare-taylor', 'wayward-lives-beautiful-experiments-hartman',
  'we-are-anonymous-olson', 'we-are-bridges-lane', 'we-carry-their-bones-kimmerle', 'we-do-this-til-we-free-us-kaba',
  'we-were-brothers-moser', 'we-were-dreamers-liu', 'web-form-design-wroblewski', 'weirdest-people-in-the-world-henrich',
  'well-trained-wife-levings', 'what-can-a-body-do-hendren', 'what-debt-demands-collier', 'what-doesn-t-kill-you-makes-you-blacker-young',
  'what-happened-clinton', 'what-have-we-here-williams', 'what-i-talk-about-when-i-talk-about', 'what-if-we-get-it-right-johnson',
  'what-my-bones-know-foo', 'what-my-mother-and-i-don-t-talk-editor', 'what-my-mother-and-i-don-t-talk-filgate', 'what-nietzsche-really-said-montinari',
  'what-she-ate-shapiro', 'what-should-my-children-do-susskind', 'what-tech-calls-thinking-daub', 'what-the-dead-know-butcher',
  'whatever-you-do-don-t-run-allison', 'when-evil-lived-in-laurel-wilkie', 'when-i-grow-up-krimstein', 'when-mckinsey-comes-to-town-bogdanich',
  'when-rabbit-howls-chase', 'when-the-game-was-ours-bird', 'when-we-were-arabs-hayoun', 'when-women-ruled-the-world-cooney',
  'where-are-your-boys-tonight-payne', 'where-the-water-goes-owen', 'where-things-touch-orang', 'while-you-were-out-kissinger',
  'white-magic-washuta', 'white-trash-isenberg', 'whiteness-of-wealth-brown', 'who-is-michael-ovitz-ovitz',
  'who-s-afraid-of-gender-butler', 'who-we-are-robinson', 'why-does-he-do-that-inside-the-minds-bancroft', 'why-fish-don-t-exist-miller',
  'why-i-m-no-longer-talking-to-white-lodge', 'why-we-get-fat-taubes', 'why-we-read-reed', 'wicca-cunningham',
  'wide-wide-sea-sides', 'wild-and-precious-life-windsor', 'wild-game-brodeur', 'wine-lover-s-daughter-fadiman',
  'witch-of-lime-street-jaher', 'witches-schiff', 'without-you-there-is-no-us-kim', 'wives-of-henry-viii-fraser',
  'wolf-at-the-table-burroughs', 'woman-in-me-spears', 'woman-life-freedom-satrapi', 'woman-they-could-not-silence-moore',
  'woman-with-one-hundred-faces-rowland', 'women-of-the-word-wilkin', 'women-rowing-north-pipher', 'women-writing-dangerously-atlas',
  'word-freak-fatsis', 'words-for-my-comrades-nguyen', 'words-without-music-glass', 'wordslut-montell',
  'work-of-art-moss', 'work-of-philosophy-henderson', 'work-won-t-love-you-back-jaffe', 'world-according-to-clarkson-clarkson',
  'world-of-wonders-nezhukumatathil', 'world-only-spins-forward-butler', 'world-s-worst-assistant-movsesian', 'world-without-mind-foer',
  'written-in-bone-black', 'x-y-cheng', 'year-1000-lacey', 'year-i-was-peter-the-great-kalb',
  'year-of-living-dangerously-galimberti', 'yes-chef-samuelsson', 'you-are-not-a-gadget-lanier', 'you-are-your-own-gym-clark',
  'you-could-make-this-place-beautiful-smith', 'you-didn-t-hear-this-from-me-mckinney', 'you-just-need-to-lose-weight-gordon', 'you-re-on-an-airplane-posey',
  'zone-to-win-moore',
  // Nov 25 intake (Theo): no direct print edition yet (2027 formats, 979-only, PRH 2025 hardcovers to revisit next intake).
  'air-borne-zimmer', 'black-moses-gayle', 'blackonomics-glinton', 'call-guerriero', 'carbon-tooze', 'deadwood-cozzens',
  'defeat-of-the-west-todd', 'end-of-death-baccouche', 'enjoyment-is-breaking-news-hoewe', 'roads-not-taken-kochan',
  'unfair-advantage-parrish', 'water-and-wall-street-doyle', 'why-learn-klingberg',
  // tk: works re-keyed in argmax #207 (Theo, Nov 25): visible now, no chosen edition yet, so they search.
  'american-poison-porter', 'animated-man-barrier', 'beaten-down-worked-up-greenhouse', 'bloomberg-bloomberg',
  'bogle-effect-balchunas', 'born-of-this-land-yung', 'building-a-company-thomas', 'built-from-scratch-marcus',
  'castles-of-steel-massie', 'cathedral-within-shore', 'computing-in-the-middle-ages-ornstein',
  'confessions-of-a-public-speaker-berkun', 'disruption-in-the-boardroom-wolfe', 'distant-force-roberts',
  'drift-into-failure-dekker', 'enzo-ferrari-monte', 'fanatical-prospecting-blount', 'first-casualty-harnden',
  'flying-blind-robinson', 'forces-for-good-mcleod', 'four-steps-to-the-epiphany-blank', 'gold-and-iron-stern',
  'honda-sanders', 'how-to-change-your-mind-pollan', 'hypomanic-edge-gartner', 'jony-ive-kahney', 'kelly-johnson',
  'last-man-standing-mcdonald', 'leadership-bs-pfeffer', 'life-of-the-cosmos-smolin', 'lincoln-s-virtues-miller',
  'mark-stern', 'master-clarey', 'mastering-the-market-cycle-marks', 'million-dollar-consulting-weiss',
  'misreading-scripture-with-western-eyes-richards', 'only-plane-in-the-sky-graff', 'operator-syndrome-frueh',
  'painted-word-wolfe', 'paradox-of-choice-schwartz', 'pentium-chronicles-colwell', 'power-of-a-positive-no-ury',
  'principles-of-communications-engineering-jacobs', 'pulitzer-morris', 'refactoring-fowler', 'refactoring-ui-wathan',
  'road-less-stupid-cunningham', 'sam-walton-trimble', 'science-the-endless-frontier-bush', 'secret-life-weiser',
  'several-short-sentences-about-writing-klinkenborg', 'slingshot-ruiz', 'stay-the-course-bogle',
  'steal-like-an-artist-kleon', 'steve-jobs-and-the-next-big-thing-stross', 'steve-jobs-in-exile-cain',
  'toyota-way-liker', 'turn-the-ship-around-marquet', 'tycoons-morris', 'tyranny-of-metrics-muller',
  'walt-disney-gabler', 'walt-disney-thomas', 'waves-in-an-impossible-sea-strassler',
  'welcome-to-the-goddamn-ice-cube-braverman', 'what-works-on-wall-street-shaughnessy',
  'when-the-tempest-gathers-milburn', 'why-greatness-cannot-be-planned-stanley', 'wizard-of-ads-williams',
    // The Economist's best books of 2026 intake (Theo, Dec 5): new search-only works whose only edition has no OL title yet; search until a pin is sourced.
  '31-inventions-that-built-our-world-elledge', '80-000-hours-todd', 'alexander-richardson', 'almighty-dollar-greeley', 'auslander-moritz', 'becoming-george-sampson', 'biological-war-jacobsen', 'butterfly-season-korsgaard', 'cauldron-montefiore', 'centrists-of-the-world-unite-wooldridge', 'claridge-s-williams', 'custody-feigel', 'doom-loop-prasad', 'everywhere-millionaire-zwick', 'first-among-equals-bejan', 'generation-maybe-cavendish', 'grim-old-days-follett', 'hinterlands-smith', 'hiroshima-8-15-tanimoto', 'hot-type-jarvis', 'how-africa-works-studwell', 'i-told-you-so-kaplan', 'intimate-animal-garcia', 'jackal-warrick', 'last-best-place-on-the-internet-cooke', 'lightning-beneath-the-sea-tabor', 'man-who-stole-the-gods-campbell', 'napoleon-and-his-marshals-roberts', 'nuremberg-women-livingstone', 'on-the-mark-hazrat', 'project-maven-manson', 'realist-sacks', 'reds-mason', 'regime-change-haberman', 'renoir-girls-ostler', 'sleuth-hound-fitzharris', 'steps-stallone', 'suing-the-kremlin-sixsmith', 'talking-classics-beard', 'they-stole-a-city-collins', 'to-rule-all-under-heaven-meyer', 'wine-burk',
    // Dec 2 release intake (Theo, Dec 7; argmax #252): new search-only works whose only edition has no OL title yet; search until a pin is sourced.
  'bait-dog-boy-rollins', 'beyond-markets-ghilarducci', 'disasters-by-design-hillhouse', 'lost-art-of-people-watching-moran', 'midas-men-poplak', 'nothing-matters-trefil',
  // 2020s push (argmax #279, Jan 2 2027): new works from an OL mini-dump, which has no edition titles; search until a full dump has them.
  '10-less-democracy-jones', 'after-the-spike-spears', 'agents-of-subversion-delury', 'american-republics-taylor',
  'american-zion-park', 'amorous-or-loving-gavin', 'arise-england-burt', 'artist-s-studio-cl-hall',
  'arts-and-minds-howes', 'assyria-frahm', 'augustus-the-strong-blanning', 'backyard-adventurer-miles',
  'bad-data-sturge', 'becoming-ella-fitzgerald-tick', 'black-cross-pluskowski', 'black-ghost-of-empire-manjapra',
  'black-holes-cox', 'boiling-moat-pottinger', 'book-wars-thompson', 'breakaway-americas-thomas',
  'british-general-election-of-2019-bale', 'candida-royalle-and-the-sexual-revolution-kamensky', 'captives-and-companions-marozzi', 'career-and-family-goldin',
  'case-for-rage-cherry', 'catland-hughes', 'chile-project-edwards', 'cigarettes-and-soviets-starks',
  'collapse-of-venezuela-rodriguez', 'culture-transplant-jones', 'dangerous-life-and-ideas-of-diogenes-the-cynic-roubineau', 'death-of-the-artist-deresiewicz',
  'decadent-society-douthat', 'economics-in-one-virus-bourne', 'edge-of-sentience-birch', 'editing-humanity-davies',
  'electric-spark-wilson', 'empire-of-silver-xu', 'empires-of-ideas-kirby', 'end-to-end-jones',
  'endless-flight-pim', 'envisioning-exoplanets-carroll', 'experience-machine-clark', 'facebook-levy',
  'facing-down-the-furies-hall', 'failed-vision-of-empire-burge', 'family-romance-strouse', 'fassbinder-thousands-of-mirrors-penman',
  'fixed-campbell', 'flat-place-masud', 'florine-stettheimer-bloemink', 'follow-the-money-johnson',
  'forbidden-desire-in-early-modern-europe-malcolm', 'forbidden-garden-parkin', 'forever-hong-kong-lee', 'fragile-cargo-brookes',
  'free-and-equal-chandler', 'from-rebel-to-ruler-saich', 'fully-grown-vollrath', 'goodbye-eastern-europe-mikanowski',
  'government-of-chance-sintomer', 'growing-moral-angle', 'hacker-s-mind-schneier', 'hayek-caldwell',
  'hayek-s-bastards-slobodian', 'high-fatland', 'hilma-af-klint-voss', 'himalaya-douglas',
  'history-has-begun-macaes', 'how-progress-ends-frey', 'how-the-world-became-rich-koyama', 'how-to-build-an-aircraft-carrier-terrill',
  'how-to-build-stonehenge-pitts', 'i-deliver-parcels-in-beijing-anyan', 'impossible-monsters-taylor', 'in-a-bad-state-schleicher',
  'in-the-land-of-ninkasi-paulette', 'indelible-city-lim', 'indian-sun-craske', 'indigenous-continent-hamalainen',
  'individualists-tomasi', 'into-the-amazon-rohter', 'invitation-to-a-banquet-dunlop', 'italy-reborn-gilbert',
  'kind-allcott', 'land-healer-fiennes', 'led-zeppelin-spitz', 'letters-to-my-weird-sisters-limburg',
  'liberalism-as-a-way-of-life-lefebvre', 'life-almost-agg', 'light-in-the-darkness-falcke', 'little-book-of-exoplanets-winn',
  'liverpool-and-the-unmaking-of-britain-wetherell', 'lourenco-da-silva-mendonca-and-the-17th-century-nafafe', 'love-and-let-die-higgs', 'ludwig-wittgenstein-gottlieb',
  'magnificent-rebels-wulf', 'marriage-question-carlisle', 'material-fall-of-roman-britain-300-525-ce-fleming', 'maybe-the-people-would-be-the-times-sante',
  'medieval-horizons-mortimer', 'messenger-loftus', 'migrant-citizenship-matsuda', 'milton-friedman-and-economic-debate-in-the-united-nelson',
  'milton-friedman-burns', 'monet-wullschlager', 'money-illusion-sumner', 'mozart-swafford',
  'muppets-in-moscow-rogoff', 'my-beautiful-sisters-popal', 'nuclear-folly-plokhy', 'off-the-scales-donnellan',
  'one-man-s-freedom-buccola', 'open-socrates-callard', 'our-brains-our-selves-husain', 'overreach-matthews',
  'parfit-edmonds', 'partition-gibbons', 'party-s-interests-come-first-torigian', 'peace-poverty-and-betrayal-matthews',
  'pioneers-of-capitalism-prak', 'places-of-tenderness-and-heat-petri', 'poet-of-revolution-mcdowell', 'predicting-our-climate-future-stainforth',
  'profit-paradox-eeckhout', 'quit-duke', 'quitting-the-nation-schlereth', 'racket-niland',
  'raising-lazarus-macy', 'reinventing-liberalism-innset', 'responding-to-the-right-robinson', 'revolutionary-temper-darnton',
  'revolutionists-burke', 'ritual-xygalatas', 'russia-s-war-mcglynn', 'russia-starts-here-amos',
  'sanatorium-palmer', 'sea-bean-huband', 'secret-lives-of-numbers-kitagawa', 'seditious-and-sinister-tribe-rayfield',
  'serious-money-knowles', 'shattered-kureishi', 'shortest-history-of-china-jaivin', 'sick-of-it-harman',
  'silence-of-the-gods-young', 'sound-tracks-lawson', 'sounds-of-life-bakker', 'sovereign-debt-investor-rahman',
  'storming-caesars-palace-revised-and-updated-orleck', 'story-of-a-heart-clarke', 'story-of-china-wood', 'stuck-monkey-paterson',
  'these-heavy-black-bones-bushell', 'this-is-europe-judah', 'thread-of-violence-connell', 'to-hell-and-back-lure',
  'to-the-success-of-our-hopeless-cause-nathans', 'two-parent-privilege-kearney', 'ukraine-s-nuclear-disarmament-kostenko', 'very-important-people-mears',
  'vienna-cockett', 'violence-of-colonial-photography-foliard', 'violent-saviors-easterly', 'volt-rush-sanderson',
  'war-and-punishment-zygar', 'war-of-empires-lyman', 'weavers-scribes-and-kings-podany', 'when-i-passed-the-statue-of-liberty-i-edward',
  'white-poverty-j', 'why-beethoven-lebrecht', 'why-plato-matters-now-hobbs', 'wild-twin-young',
].sort();
const work = (buy, extra = {}) => ({ id: 'w', title: 'The Wealth of Nations: An Inquiry', authors: [{ name: 'Adam Smith' }], buy, ...extra });
test('the shipped config carries the Associates tag with the disclosure on', () => {
  const c = readBuyConfig();
  assert.equal(c.marketplace, 'www.amazon.com');
  assert.equal(c.tag, 'stoareads-20');
  assert.equal(c.disclosureEnabled, true);
});
test('every Amazon link on the built site carries the tag, is marked sponsored, and has the disclosure on its page', { skip: process.env.STOA_GALLERY === '0' }, async () => {
  const { readdirSync, readFileSync: read } = await import('node:fs');
  const site = new URL('../site/', import.meta.url);
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(new URL(`${d.name}/`, dir)) : d.name.endsWith('.html') ? [new URL(d.name, dir)] : []));
  let pages = 0;
  for (const f of walk(site)) {
    const html = read(f, 'utf8');
    const links = [...html.matchAll(/<a [^>]*href="(https:\/\/www\.amazon\.com[^"]*)"[^>]*>/g)];
    if (!links.length) continue;
    pages++;
    for (const [tag, href] of links) {
      assert.match(href.replaceAll('&amp;', '&'), /[?&]tag=stoareads-20(&|$)/, `${f.pathname}: ${href}`);
      assert.match(tag, /rel="sponsored noopener"/, f.pathname);
    }
    assert.ok(html.includes(DISCLOSURE), `${f.pathname}: disclosure`);
  }
  assert.ok(pages > 1000, `${pages} pages with Amazon links`);
});

test('Amazon\'s disclosure wording is verbatim', () => {
  assert.equal(DISCLOSURE, 'As an Amazon Associate I earn from qualifying purchases.');
});

test('a tag without the disclosure, a bad tag or another marketplace is a build error', () => {
  assert.throws(() => buyConfig({ tag: 'test-20' }), /disclosureEnabled/);
  assert.throws(() => buyConfig({ tag: 'bad tag!', disclosureEnabled: true }), /valid/);
  assert.throws(() => buyConfig({ marketplace: 'amzn.to' }), /marketplace/);
});

test('ISBN checks: valid 978 converts, 979 and bad check digits do not', () => {
  assert.equal(isbn13('978-0-14-044926-6'), '9780140449266');
  assert.equal(isbn10('9780140449266'), '0140449264');
  assert.equal(isbn10('9780306406157'), '0306406152');
  assert.equal(isbn10('9780140449267'), null); // bad check digit
  assert.equal(isbn10('9798600000006'), null); // 979: no ISBN-10
  assert.equal(isbn10('9780804429573'), '080442957X'); // X check digit
});

test('direct link only for a verified print edition', () => {
  const ok = { isbn13: '9780140449266', isbn10: '0140449264', title: 'The Wealth of Nations', format: 'Paperback', edition: 'ol:OL1M' };
  assert.equal(verifiedIsbn10(work(ok)), '0140449264');
  assert.equal(verifiedIsbn10(work({ ...ok, isbn10: '0140449265' })), null, 'mismatched ISBN-10');
  assert.equal(verifiedIsbn10(work({ ...ok, format: 'Audio CD' })), null, 'audio');
  assert.equal(verifiedIsbn10(work({ ...ok, format: 'Kindle Edition' })), null, 'ebook');
  assert.equal(verifiedIsbn10(work({ search: true, reason: 'no-english-print' })), null);
  assert.equal(verifiedIsbn10(work(undefined)), null);
  assert.equal(verifiedIsbn10(work({ ...ok, title: undefined })), null, 'no edition title');
  assert.equal(verifiedIsbn10(work({ ...ok, title: 'William Blake' }, { title: 'Blake' })), null, 'another book merged into the work');
  const l = buyLink(work(ok), off);
  assert.deepEqual(l, { kind: 'direct', href: 'https://www.amazon.com/dp/0140449264', label: 'Buy on Amazon', rel: 'noopener', disclosure: null });
});

// WS-61 (Atlas, Nov 9): a work with no 978- print edition takes a hand-pinned ASIN read off the untagged amazon.com page.
test('a pinned ASIN links direct only with its untagged amazon.com source page', () => {
  const ok = { isbn13: '9798000000000', isbn10: null, asin: 'B0TEST1234', asinSource: 'https://www.amazon.com/Some-Book/dp/B0TEST1234', title: 'Some Book', format: 'paperback' };
  const w = (b) => work(b, { title: 'Some Book' });
  assert.equal(verifiedIsbn10(w(ok)), null, 'no ISBN-10');
  assert.equal(verifiedAsin(w(ok)), 'B0TEST1234');
  assert.equal(buyLink(w(ok), off).href, 'https://www.amazon.com/dp/B0TEST1234');
  assert.equal(buyLink(w(ok), tagged).href, 'https://www.amazon.com/dp/B0TEST1234?tag=' + tagged.tag);
  assert.equal(verifiedAsin(w({ ...ok, asinSource: 'https://www.amazon.com/dp/B0TEST1234?tag=x-20' })), null, 'tagged source');
  assert.equal(verifiedAsin(w({ ...ok, asinSource: 'https://us.amazon.com/Some-Book/dp/B0TEST1234' })), 'B0TEST1234', 'us. host');
  assert.equal(verifiedAsin(w({ ...ok, asinSource: 'https://www.amazon.co.uk/dp/B0TEST1234' })), null, 'not amazon.com');
  assert.equal(verifiedAsin(w({ ...ok, asinSource: 'https://www.amazon.com/dp/B0OTHER123' })), null, 'page for another ASIN');
  assert.equal(verifiedAsin(w({ ...ok, asin: '0140449264' })), null, 'not B0 form');
  assert.equal(verifiedAsin(w({ ...ok, title: 'Another Book' })), null, 'title mismatch');
  assert.equal(verifiedAsin(w({ search: true })), null);
  // Print by default (Iris on #306): a Kindle or formatless ASIN needs kindleOnly (no print edition exists).
  assert.equal(verifiedAsin(w({ ...ok, format: 'Kindle Edition' })), null, 'kindle without kindleOnly');
  assert.equal(verifiedAsin(w({ ...ok, format: '' })), null, 'no format');
  assert.equal(verifiedAsin(w({ ...ok, format: 'Kindle Edition', kindleOnly: true })), 'B0TEST1234', 'kindle-only book');
});

test('title match: subtitle, article, & and accents do not matter; another title does', () => {
  assert.ok(titleMatches({ title: 'Guns, Germs, and Steel: The Fates' }, 'Guns, germs & steel'));
  assert.ok(titleMatches({ title: 'The Planets' }, 'Planets'));
  assert.ok(titleMatches({ title: 'On the Origin of Species' }, 'The Origin of Species'));
  assert.ok(!titleMatches({ title: 'On Liberty' }, 'Liberty'), 'only "On the" is dropped, not "On"');
  assert.ok(titleMatches({ title: 'Ça ira' }, 'Ca Ira: a novel'));
  assert.ok(!titleMatches({ title: 'Blake' }, 'William Blake'));
  assert.ok(!titleMatches({ title: 'Lettres philosophiques' }, 'Letters on England'), 'a translated title searches: safe side');
});

test('the fallback is an encoded title-and-author book search, also labelled "Buy on Amazon"', () => {
  const l = buyLink(work(undefined, { title: 'Guns, Germs & Steel: The Fates', authors: [{ name: 'Jared Diamond' }] }), off);
  assert.equal(l.kind, 'search');
  assert.equal(l.label, 'Buy on Amazon');
  assert.equal(l.href, 'https://www.amazon.com/s?k=Guns%2C+Germs+%26+Steel+Jared+Diamond&i=stripbooks');
  assert.equal(searchText({ title: 'Meditations', authors: [] }), 'Meditations');
});

test('with a tag: tag on the link, rel sponsored, disclosure next to it', () => {
  const l = buyLink(work({ isbn13: '9780140449266', isbn10: '0140449264', title: 'The Wealth of Nations', format: 'Paperback' }), tagged);
  assert.equal(l.href, 'https://www.amazon.com/dp/0140449264?tag=test-20');
  assert.equal(l.rel, 'sponsored noopener');
  assert.equal(l.disclosure, DISCLOSURE);
  const html = buyLinkHtml(work({ isbn13: '9780140449266', isbn10: '0140449264', title: 'The Wealth of Nations', format: 'Paperback' }), tagged);
  assert.match(html, /^<p class="buy-link"><a [^>]*href="https:\/\/www\.amazon\.com\/dp\/0140449264\?tag=test-20"[^>]*>Buy on Amazon <span aria-hidden="true">↗<\/span><\/a><span class="buy-note">As an Amazon Associate I earn from qualifying purchases\.<\/span><\/p>$/);
  assert.match(html, / target="_blank" rel="sponsored noopener" aria-label="Buy on Amazon: The Wealth of Nations \(opens Amazon in a new tab\)"/);
  // "Buy on Amazon" opens the book, never a search: no verified edition, no button.
  assert.equal(buyLinkHtml(work(undefined), tagged), '');
});

test('no price, stock, rating or format ever comes out of the module', () => {
  const l = buyLink(work({ isbn13: '9780140449266', isbn10: '0140449264', title: 'The Wealth of Nations', format: 'Paperback', price: '$9.99', stock: 'In stock' }), tagged);
  assert.deepEqual(Object.keys(l).sort(), ['disclosure', 'href', 'kind', 'label', 'rel']);
  assert.doesNotMatch(buyLinkHtml(work(undefined), tagged), /\$|stock|★|rating/i);
});

// The whole visible catalog: every work gets a well-formed link straight to Amazon.
// Picks are matched by their real ids, the way scripts/books.mjs builds them (Ledger).
const ov = readOverlay(join(root, 'data'));
const editorial = Object.fromEntries(Object.entries(ov.editorial || {}).map(([id, t]) => [id, parseEditorial(id, t)]));
const topics = applySite(parseBooks(readFileSync(join(root, 'data/BOOKS.md'), 'utf8')), { subjects: parseSubjects(ov.subjects), books: parseSiteBooks(ov.books), editorial }, FICTION_TOPICS);
const pickBooks = topics.flatMap((t) => t.books);
const { works, picks } = parseCatalog(ov.catalog, new Set(pickBooks.map((b) => b.id)));
const visible = [...works, ...Object.values(picks)];
// Hand-picked books with no catalog record (meditations, walden, ...): no edition data, so search.
const unrecorded = pickBooks.filter((b) => !picks[b.id]);

test('hand-picked books with no catalog record get a title-and-author search', () => {
  assert.ok(unrecorded.length > 0);
  for (const b of unrecorded) {
    const l = buyLink(b, off);
    assert.equal(l.kind, 'search', b.id);
    const k = new URL(l.href).searchParams.get('k');
    assert.ok(k.startsWith(String(b.title).split(':')[0].trim()), `${b.id}: search names the title`);
    if (b.author) assert.ok(k.length > String(b.title).split(':')[0].trim().length, `${b.id}: search names the author`);
  }
});

test('every visible work gets a well-formed Amazon link (whole catalog)', () => {
  assert.ok(visible.length > 1000, `catalog loaded (${visible.length})`);
  for (const config of [off, tagged]) {
    for (const w of visible) {
      const l = buyLink(w, config);
      const u = new URL(l.href);
      assert.equal(u.origin, 'https://www.amazon.com', w.id);
      assert.match(l.label, /Amazon/, w.id);
      if (l.kind === 'direct') {
        assert.match(u.pathname, /^\/dp\/(?:\d{9}[\dX]|B0[0-9A-Z]{8})$/, w.id);
        if (u.pathname.startsWith('/dp/B0')) assert.equal(u.pathname, `/dp/${verifiedAsin(w)}`, `${w.id}: an ASIN only from a verified pin`);
      }
      else {
        assert.equal(u.pathname, '/s', w.id);
        assert.equal(u.searchParams.get('i'), 'stripbooks', w.id);
        const surname = w.authors[0]?.name.split(' ').pop();
        assert.ok(u.searchParams.get('k').includes(surname), `${w.id}: search names the author`);
      }
      assert.equal(u.searchParams.get('tag'), config.tag || null, w.id);
    }
  }
});

test('every visible work has a chosen print edition or a known search fallback', (t) => {
  const withBuy = visible.filter((w) => w.buy);
  if (!withBuy.length) return t.skip('waiting on the catalog `buy` field (Ledger, H2)');
  // Until edition titles land (Ledger, from the OL editions dump), no direct link can be verified:
  // every work searches. That is the safe state, and the pinned list below applies after.
  if (!withBuy.some((w) => w.buy.title)) {
    assert.deepEqual(visible.filter((w) => verifiedIsbn10(w)).map((w) => w.id), []);
    return t.skip('edition titles not in the catalog yet: all links search');
  }
  assert.deepEqual(visible.filter((w) => !w.buy).map((w) => w.id), [], 'works with no buy field');
  const search = visible.filter((w) => !directId(w)).map((w) => w.id).sort();
  assert.deepEqual(search, KNOWN_SEARCH);
});

// The built site (Forge and Sage on #153): every book page has exactly one Amazon link, straight to
// amazon.com, and the disclosure travels with any tag.
import { readdirSync, existsSync } from 'node:fs';
import { OLD_ONLY, GALLERY_ONLY } from './mode.mjs';
const built = (dir) => readdirSync(join(root, dir)).map((d) => join(root, dir, d, 'index.html')).filter(existsSync);

test('every built book page has at most one Amazon link, with no tag while the config has none', { skip: OLD_ONLY }, () => {
  const pages = [...built('site/book'), ...readdirSync(join(root, 'site/books')).flatMap((t) => (existsSync(join(root, 'site/books', t, 'index.html')) && !t.includes('.') ? built(`site/books/${t}`) : []))];
  assert.ok(pages.length > 1000);
  let direct = 0;
  let seen = 0;
  for (const f of pages) {
    const html = readFileSync(f, 'utf8');
    if (!/<article class="wrap book-page/.test(html)) continue; // listing pages under /books/<shelf>/
    const links = html.match(/<a [^>]*href="https:\/\/www\.amazon\.com\/[^"]*"[^>]*>/g) || [];
    assert.ok(links.length <= 1, f);
    if (!links.length) continue; // no verified edition: no button
    assert.match(links[0], /target="_blank"/, f);
    assert.match(links[0], /aria-label="Buy on Amazon[:( ]/, f);
    if (readBuyConfig().tag) assert.match(html, /As an Amazon Associate I earn from qualifying purchases\./, f);
    else assert.doesNotMatch(links[0], /[?&]amp;tag=|[?&]tag=/, f);
    seen++;
    if (/data-buy="direct"/.test(links[0])) direct++;
  }
  assert.ok(seen > 1300, `book pages: ${seen}`);
  assert.ok(direct > 1000, `direct links: ${direct}`);
});

// WS-4 (#154) dropped the "No ads, affiliate links or paid placement" copy; it must not come back
// by accident, tag or no tag (Sage, #160 review).
test('the "no affiliate links" copy stays off the site', () => {
  for (const f of ['site/index.html', 'site/books/index.html', 'site/about/index.html', 'site/privacy/index.html']) {
    if (!existsSync(join(root, f))) continue;
    assert.doesNotMatch(readFileSync(join(root, f), 'utf8'), /affiliate links/i, f);
  }
});

// Forge, #160 review: book pages load css/books.css, so the button's 48px floor has to live there.
test('the buy button keeps its 48px floor in the sheet book pages load', { skip: OLD_ONLY }, () => {
  const css = readFileSync(join(root, 'site/css/books.css'), 'utf8');
  assert.match(css, /\.buy-link \.button \{[^}]*min-height: 48px;/);
  const first = readdirSync(join(root, 'site/book'))[0];
  assert.match(readFileSync(join(root, 'site/book', first, 'index.html'), 'utf8'), /href="\/css\/books\.css/);
});

test('the disclosure reads on the navy book band: it takes the band\'s soft ink (stoareads-20)', () => {
  assert.match(readFileSync(new URL('../site/css/gallery.css', import.meta.url), 'utf8'), /\.bk \.note \{\n  color: var\(--band-soft\);\n\}/);
});

// Picks with no catalog record (#296 follow-up, Theo): pick-covers.tsv's sourced, Vera-checked ISBN-13 is their buy
// edition, so the 36 picks it covers link straight to the book. A verified catalog buy is never replaced.
import { withPickBuys } from '../scripts/catalog.mjs';
test('withPickBuys gives catalog-less picks the pick-covers edition, and keeps a verified catalog buy', () => {
  const tsv = 'pick_id\tisbn13\tisbn_source\tcover_source\tcover_id\nsilk\t9781101912379\thttps://www.penguinrandomhouse.com/books/253699/\topenlibrary\t1\nnew\t9798000000000\thttps://x.example/\topenlibrary\t2\nkept\t9780140449150\thttps://x.example/\topenlibrary\t3\n';
  const kept = { title: 'The Prince', buy: { isbn13: '9780199535699', isbn10: '0199535698', title: 'The Prince' } };
  const out = withPickBuys({ kept }, tsv, (id) => ({ silk: 'The Silk Roads', new: 'New', kept: 'The Prince' })[id]);
  assert.deepEqual(out.silk.buy, { isbn13: '9781101912379', isbn10: '1101912375', title: 'The Silk Roads', source: 'https://www.penguinrandomhouse.com/books/253699/' });
  assert.equal(verifiedIsbn10({ title: 'The Silk Roads', ...out.silk }), '1101912375');
  assert.equal(out.new, undefined, 'a 979- ISBN has no ISBN-10: still a search');
  assert.deepEqual(out.kept, kept);
});

test('every pick in pick-covers.tsv links straight to its edition on the built site', { skip: GALLERY_ONLY }, () => {
  const rows = readFileSync(join(root, 'data/catalog/pick-covers.tsv'), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => l.split('\t'));
  const works = new Set(readFileSync(join(root, 'data/catalog/works.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id));
  const page = (id) => join(root, 'site/book', id, 'index.html');
  // Picks with no catalog record; a pick that is also a catalog work takes its catalog buy edition.
  const checked = rows.filter(([id, thirteen]) => !works.has(id) && isbn10(thirteen) && existsSync(page(id)));
  // 30 until Nov 14, when 25 curated picks gained catalog records and now take their catalog buy edition (Theo).
  // 7 from Nov 21, when The Silk Roads gained a catalog record (wide net W2).
  // 4 from Nov 21, when 3 more picks gained catalog records from the Five Books wide net (W3a); 3 from W3c.
  assert.ok(checked.length >= 3, `only ${checked.length} picks checked`);
  for (const [id, thirteen] of checked) assert.match(readFileSync(page(id), 'utf8'), new RegExp(`amazon\\.com/dp/${isbn10(thirteen)}\\b`), id);
});

// Every Amazon link carries the site's tag, and a book's button reads "Buy on Amazon", direct or not.
test('every Amazon link on the built site carries the tag, and every book button reads "Buy on Amazon"', () => {
  const { tag } = readBuyConfig();
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.(html|txt)$/.test(e.name) ? [join(d, e.name)] : []));
  let links = 0;
  let buttons = 0;
  for (const f of walk(join(root, 'site'))) {
    const html = readFileSync(f, 'utf8');
    for (const [href] of html.matchAll(/https:\/\/www\.amazon\.com\/[^"'\s<]*/g)) {
      links++;
      if (tag) assert.match(href, new RegExp(`[?&](amp;)?tag=${tag}(&|$)`), `${f}: ${href}`);
    }
    for (const [a] of html.matchAll(/<a [^>]*data-buy="(?:direct|search)"[^>]*>[^<]*/g)) {
      buttons++;
      assert.match(a, />Buy on Amazon $/, f);
      // "Buy on Amazon" opens the book itself, never a search.
      assert.match(a, /data-buy="direct"/, f);
      assert.match(a, /href="https:\/\/www\.amazon\.com\/dp\//, f);
    }
  }
  assert.ok(links > 1000, `Amazon links: ${links}`);
  assert.ok(buttons > 1000, `buy buttons: ${buttons}`);
  assert.doesNotMatch(readFileSync(join(root, 'scripts/buy.mjs'), 'utf8'), /'Search Amazon'/);
});
