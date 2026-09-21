/* My info — everything Andy pastes into creator and partner forms, in one
   place: who he is, where to find him, and "tell us about yourself" in the
   voice of each brand. Pure data and pure helpers; the screen renders it, the
   worker stores an edited copy under the `myinfo` setting.

   Two brands, never mixed (see outreach.js): andyssarchives for UGC and
   influencer work, Realis Studio for websites and social media. Nothing here
   uses Andy's full name in a text a client would read. */

export const DEFAULT_MYINFO = {
  person: {
    name: 'Andy',
    location: 'Brussels, Belgium',
    languages: 'Dutch, French, English — native delivery in all three',
    phone: '+32 400 00 00 00',
    inbox: 'owner@example.com (private — the brand addresses below are what goes on forms)',
  },
  channels: [
    { label: 'TikTok', handle: '@fieldnote.studio', url: 'https://www.tiktok.com/@fieldnote.studio', audience: '' },
    { label: 'Instagram', handle: '@andyssarchives', url: 'https://www.instagram.com/andyssarchives', audience: '' },
    { label: 'YouTube', handle: '@andyssarchives', url: 'https://www.youtube.com/@andyssarchives', audience: '' },
    { label: 'LinkedIn', handle: 'owner', url: 'https://www.example.com/fieldnote', audience: '' },
    { label: 'Portfolio — UGC', handle: 'andyssarchives.com', url: 'https://andyssarchives.com', audience: '' },
    { label: 'Portfolio — websites', handle: 'realisstudio.com', url: 'https://realisstudio.com', audience: '' },
  ],
  brands: {
    archive: {
      name: 'andyssarchives',
      email: 'contact@andyssarchives.com',
      site: 'https://andyssarchives.com',
      offer: 'UGC and short-form video: talking head, product demo, unboxing, tutorial, day-in-the-life. Written, shot, lit and edited by me. Native Dutch, French and English, so one shoot covers three markets. Raw footage and usage rights on request, priced separately.',
      categories: 'Beauty and skincare · tech and apps · food and drink · lifestyle · home',
      history: 'Long-term ambassador for Brand One, Brand Two, Brand Three and Brand Four; paid campaigns for Brand Five and Brand Six. Before that, in-store fragrance for two fragrance houses. Film-production background; also a full-stack developer.',
      about: {
        EN: "I'm Andy, a filmmaker and UGC creator running a small studio, andyssarchives, based in Brussels. I deliver natively in Dutch, French and English — in practice, the same campaign in two or three language versions from one shoot, with no second casting. Background: long-term ambassador for Brand One, Brand Two, Brand Three and Brand Four, paid campaigns for Brand Five and Brand Six, and a film-production background, so I write, shoot, light and edit myself. I also build software, which makes me quick on the tech and app briefs other creators tend to avoid.",
        FR: "Je suis Andy, vidéaste et créateur UGC, à la tête d'un petit studio, andyssarchives, basé à Bruxelles. Je livre en néerlandais, en français et en anglais — concrètement, la même campagne en deux ou trois versions linguistiques depuis un seul tournage, sans second casting. Parcours : ambassadeur longue durée pour Brand One, Brand Two, Brand Three et Brand Four, campagnes rémunérées pour Brand Five et Brand Six, et une formation en production audiovisuelle — j'écris, je filme, j'éclaire et je monte moi-même. Je développe aussi des logiciels, ce qui me rend rapide sur les briefs tech et applis.",
        NL: 'Ik ben Andy, filmmaker en UGC-creator met een kleine studio, andyssarchives, in Brussel. Ik lever native in het Nederlands, Frans en Engels — in de praktijk: dezelfde campagne in twee of drie taalversies vanuit één draaidag, zonder tweede casting. Achtergrond: langlopend ambassadeurschap voor Brand One, Brand Two, Brand Three en Brand Four, betaalde campagnes voor Brand Five en Brand Six, en een achtergrond in filmproductie — ik schrijf, film, belicht en monteer zelf. Daarnaast bouw ik software, waardoor ik snel ben op tech- en app-briefings waar andere creators vanaf blijven.',
      },
      short: {
        EN: 'Filmmaker and UGC creator in Brussels (andyssarchives). Native NL/FR/EN: one shoot, three markets. Ex-ambassador Brand One, Brand Two, Brand Three, Brand Four; campaigns for Brand Five and Brand Six. I write, shoot, light and edit myself.',
        FR: "Vidéaste et créateur UGC à Bruxelles (andyssarchives). Natif NL/FR/EN : un tournage, trois marchés. Ex-ambassadeur Brand One, Brand Two, Brand Three, Brand Four ; campagnes pour Brand Five et Brand Six. J'écris, filme, éclaire et monte moi-même.",
        NL: 'Filmmaker en UGC-creator in Brussel (andyssarchives). Native NL/FR/EN: één draaidag, drie markten. Ex-ambassadeur Brand One, Brand Two, Brand Three, Brand Four; campagnes voor Brand Five en Brand Six. Ik schrijf, film, belicht en monteer zelf.',
      },
    },
    realis: {
      name: 'Realis Studio',
      email: 'hello@realisstudio.com',
      site: 'https://realisstudio.com',
      offer: 'Complete website rebuilds — new structure, new design, fast on mobile, ready to be found — and the social media that sends people to them. Trilingual sites (NL/FR/EN) as standard.',
      categories: 'Architects · plastic surgeons · established Belgian practices and studios',
      history: 'Recent work: docteuraubin.example (plastic surgeon, Brussels) and victorlouislemaire.com (architecture practice).',
      about: {
        EN: 'Realis Studio is a Brussels studio specialised in websites and social media for architects and plastic surgeons. We design and build complete rebuilds — new structure, new design, fast on mobile, ready to be found — and we can run the social media that sends people to them. Trilingual (Dutch, French, English) as standard. Recent work includes an architecture practice and a plastic surgeon in Brussels.',
        FR: "Realis Studio est un studio bruxellois spécialisé dans les sites web et les réseaux sociaux des architectes et des chirurgiens plasticiens. Nous concevons et réalisons des refontes complètes — nouvelle structure, nouveau design, rapide sur mobile, prêt à être trouvé — et nous pouvons gérer les réseaux sociaux qui y amènent du monde. Trilingue (néerlandais, français, anglais) par défaut. Récemment : un bureau d'architectes et un chirurgien plasticien à Bruxelles.",
        NL: 'Realis Studio is een Brussels studio gespecialiseerd in websites en social media voor architecten en plastisch chirurgen. We ontwerpen en bouwen volledige herbouwen — nieuwe structuur, nieuw ontwerp, snel op mobiel, klaar om gevonden te worden — en we kunnen de social media doen die mensen naar de site brengt. Drietalig (Nederlands, Frans, Engels) als standaard. Recent onder meer een architectenbureau en een plastisch chirurg in Brussel.',
      },
      short: {
        EN: 'Realis Studio, Brussels: websites and social media for architects and plastic surgeons. Complete rebuilds, trilingual, fast on mobile. Recent: an architecture practice and a plastic surgeon in Brussels.',
        FR: 'Realis Studio, Bruxelles : sites web et réseaux sociaux pour architectes et chirurgiens plasticiens. Refontes complètes, trilingues, rapides sur mobile. Récemment : un bureau d\'architectes et un chirurgien plasticien à Bruxelles.',
        NL: 'Realis Studio, Brussel: websites en social media voor architecten en plastisch chirurgen. Volledige herbouwen, drietalig, snel op mobiel. Recent: een architectenbureau en een plastisch chirurg in Brussel.',
      },
    },
  },
};

export const LANGS = ['EN', 'FR', 'NL'];

/** Deep-merge a saved copy onto the defaults, so a new default field shows
 *  up even in a copy saved before it existed. Arrays (channels) are taken
 *  whole from the saved copy when present. */
export function mergeMyInfo(saved) {
  if (!saved || typeof saved !== 'object') return structuredClone(DEFAULT_MYINFO);
  const out = structuredClone(DEFAULT_MYINFO);
  out.person = { ...out.person, ...(saved.person || {}) };
  if (Array.isArray(saved.channels)) out.channels = saved.channels.map((c) => ({ label: '', handle: '', url: '', audience: '', ...c }));
  for (const key of Object.keys(out.brands)) {
    const s = saved.brands?.[key] || {};
    out.brands[key] = {
      ...out.brands[key], ...s,
      about: { ...out.brands[key].about, ...(s.about || {}) },
      short: { ...out.brands[key].short, ...(s.short || {}) },
    };
  }
  return out;
}

/** Every text a form might ask for, flat, with a label — what the screen
 *  renders and what "copy" puts on the clipboard. */
export function fieldsFor(info) {
  const out = [];
  const p = info.person;
  out.push({ group: 'person', key: 'name', label: 'First name', value: p.name });
  out.push({ group: 'person', key: 'location', label: 'Location', value: p.location });
  out.push({ group: 'person', key: 'languages', label: 'Languages', value: p.languages });
  out.push({ group: 'person', key: 'phone', label: 'Phone', value: p.phone });
  out.push({ group: 'person', key: 'inbox', label: 'Inbox', value: p.inbox });
  for (const [key, b] of Object.entries(info.brands)) {
    out.push({ group: key, key: 'email', label: 'Email on forms', value: b.email });
    out.push({ group: key, key: 'site', label: 'Website', value: b.site });
    out.push({ group: key, key: 'offer', label: 'What I offer', value: b.offer });
    out.push({ group: key, key: 'categories', label: 'Categories', value: b.categories });
    out.push({ group: key, key: 'history', label: 'Track record', value: b.history });
    for (const lang of LANGS) out.push({ group: key, key: `short.${lang}`, label: `Short bio · ${lang}`, value: b.short[lang] });
    for (const lang of LANGS) out.push({ group: key, key: `about.${lang}`, label: `Tell us about yourself · ${lang}`, value: b.about[lang] });
  }
  return out;
}
