// The 13 subjects (WS-64 names): id, address slug, label and gloss. Canonical for stoareads.com and the app
// (shared/discover/, copied byte-identical to the app's public/discover/ with a manifest and a drift test).
export const SUBJECTS_V2 = [
  { id: 'history', label: 'History', gloss: 'How we got here, told by people who check their sources.' },
  { id: 'lives', slug: 'biography-and-memoir', label: 'Biography and memoir', gloss: 'Lives worth knowing, from the people who wrote them and the people who lived them.' },
  { id: 'society', label: 'Society', gloss: 'How people live together: cities, crime, schools and sport.' },
  { id: 'politics', label: 'Politics and power', gloss: 'How people govern, and what power does to them.' },
  { id: 'economics', label: 'Economics', gloss: 'How wealth is made, shared and lost.' },
  { id: 'science', label: 'Science', gloss: 'How the world works, and how we found out.' },
  { id: 'technology', label: 'Technology', gloss: 'The machines, codes and systems that changed how we live.' },
  { id: 'health', label: 'Health and medicine', gloss: 'Bodies, disease, and what medicine can and can’t do.' },
  { id: 'mind', slug: 'psychology', label: 'Psychology', gloss: 'How people think, decide and behave.' }, // WS-64 (Seph, Nov 9)
  { id: 'philosophy', label: 'Philosophy and religion', gloss: 'Big questions about how to live, what we can know, and what people have believed.' },
  { id: 'nature', label: 'Nature and travel', gloss: 'The natural world, and the places worth the journey.' }, // WS-64
  { id: 'arts', slug: 'design', label: 'Design and the arts', gloss: 'Design, art, music, film and writing, and the people who did them well.' }, // WS-64
  { id: 'business', label: 'Business', gloss: 'How companies are built, run and brought down.' }, // WS-46
].map((s) => ({ ...s, slug: s.slug || s.id }));
