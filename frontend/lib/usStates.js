/** “New York” on a profile and “NY” on a listing are one state. The planner has the same list
 * (backend/core/data/us_states.json; lib/moreTools.test.mjs compares them).
 * @type {Record<string, string>} */
export const US_STATES = Object.fromEntries((
  'alabama al;alaska ak;arizona az;arkansas ar;california ca;colorado co;connecticut ct;delaware de;district of columbia dc;florida fl;georgia ga;' +
  'hawaii hi;idaho id;illinois il;indiana in;iowa ia;kansas ks;kentucky ky;louisiana la;maine me;maryland md;massachusetts ma;michigan mi;minnesota mn;' +
  'mississippi ms;missouri mo;montana mt;nebraska ne;nevada nv;new hampshire nh;new jersey nj;new mexico nm;new york ny;north carolina nc;north dakota nd;' +
  'ohio oh;oklahoma ok;oregon or;pennsylvania pa;puerto rico pr;rhode island ri;south carolina sc;south dakota sd;tennessee tn;texas tx;utah ut;' +
  'vermont vt;virginia va;washington wa;west virginia wv;wisconsin wi;wyoming wy'
).split(';').map((row) => [row.slice(0, -3), row.slice(-2)]))
