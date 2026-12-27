const gta = 'Toronto|Peel Region|York Region|Durham Region|Halton Region'
const northwest = 'Kenora District|Rainy River District|Thunder Bay District'
const northeast = 'Cochrane District|Algoma District|Sudbury District|Timiskaming District|Nipissing District|Manitoulin District|Parry Sound District'
const southwest = 'Middlesex County|Elgin County|Essex County|Chatham-Kent|Lambton County|Oxford County|Perth County|Huron County|Bruce County|Grey County|Brant County|Norfolk County|Haldimand County|Wellington County|Waterloo Region'
const central = 'Simcoe County|Dufferin County|Muskoka District|Haliburton County|Kawartha Lakes|Peterborough County|Northumberland County|Hastings County|Prince Edward County'
const east = 'Ottawa|Frontenac County|Lennox and Addington County|Leeds and Grenville|Stormont, Dundas and Glengarry|Prescott and Russell|Lanark County|Renfrew County'
const okanagan = 'North Okanagan|Central Okanagan|Okanagan-Similkameen'
const kootenays = 'Kootenay Boundary|Central Kootenay|East Kootenay'

/** Parts of Canada people name that are no one town, as the counties and regions in places.json, or whole provinces ('@').
 * Every county and region is also known by its own name, so “Simcoe County” and “the Region of Peel” need no row here.
 * Server only, with the list of towns.
 * [what it is called, what it covers, other names for it]
 * @type {[string, string, string?][]} */
export const areas = [
  ['Greater Toronto Area', gta, 'gta|greater toronto|toronto area|toronto and area|toronto region'],
  ['Greater Toronto and Hamilton Area', `${gta}|Hamilton`, 'gtha'],
  ['Golden Horseshoe', `${gta}|Hamilton|Niagara Region|Waterloo Region|Wellington County|Brant County|Haldimand County|Dufferin County|Simcoe County|Kawartha Lakes|Peterborough County|Northumberland County`, 'greater golden horseshoe'],
  ['Peel Region', 'Peel Region', 'peel'],
  ['Durham Region', 'Durham Region', 'durham'],
  ['Halton Region', 'Halton Region', 'halton'],
  ['Niagara Region', 'Niagara Region', 'niagara|niagara peninsula'],
  ['Muskoka', 'Muskoka District', 'muskoka|muskokas'],
  ['Waterloo Region', 'Waterloo Region', 'kitchener waterloo|waterloo kitchener|kitchener waterloo cambridge|k w|kw'],
  ['The Kawarthas', 'Kawartha Lakes|Peterborough County', 'kawarthas|kawartha'],
  ['Cottage country', 'Muskoka District|Haliburton County|Kawartha Lakes|Parry Sound District'],
  ['Grey Bruce', 'Grey County|Bruce County', 'bruce peninsula|grey bruce'],
  ['Haldimand-Norfolk', 'Haldimand County|Norfolk County', 'haldimand'],
  ['Quinte', 'Hastings County|Prince Edward County', 'bay of quinte|quinte region'],
  ['Norfolk County', 'Norfolk County', 'norfolk'],
  ['Brant County', 'Brant County', 'brant'],
  ['Ottawa Valley', 'Renfrew County|Lanark County|Ottawa'],
  ['National Capital Region', 'Ottawa|Outaouais', 'ottawa gatineau|gatineau ottawa'],
  ['Algoma District', 'Algoma District', 'algoma'],
  ['Nipissing District', 'Nipissing District', 'nipissing'],
  ['Manitoulin District', 'Manitoulin District', 'manitoulin|manitoulin island'],
  ['Northern Ontario', `${northwest}|${northeast}`, 'north ontario'],
  ['Northwestern Ontario', northwest, 'northwest ontario'],
  ['Northeastern Ontario', northeast, 'northeast ontario'],
  ['Southwestern Ontario', southwest, 'southwest ontario'],
  ['Central Ontario', central],
  ['Eastern Ontario', east, 'east ontario'],
  ['Southeastern Ontario', 'Hastings County|Prince Edward County|Lennox and Addington County|Frontenac County|Leeds and Grenville|Lanark County', 'southeast ontario'],
  ['Southern Ontario', `${gta}|Hamilton|Niagara Region|${southwest}|${central}|${east}`, 'south ontario'],
  ['Metro Vancouver', 'Metro Vancouver', 'greater vancouver|greater vancouver area|vancouver area|vancouver and area|gva'],
  ['Lower Mainland', 'Metro Vancouver|Fraser Valley'],
  ['Vancouver Island', 'Capital Region|Cowichan Valley|Nanaimo|Comox Valley|Strathcona|Alberni-Clayoquot|Mount Waddington'],
  ['Greater Victoria', 'Capital Region', 'victoria area|crd'],
  ['The Okanagan', okanagan, 'okanagan|okanagan valley'],
  ['The Kootenays', kootenays, 'kootenays|kootenay|kootenay region'],
  ['Sea-to-Sky', 'Squamish-Lillooet', 'sea to sky corridor'],
  ['BC Interior', `${okanagan}|${kootenays}|Thompson-Nicola|Columbia-Shuswap|Cariboo`, 'interior british columbia|british columbia interior|interior of british columbia'],
  ['Northern BC', 'Peace River|Stikine Region|North Coast|Kitimat-Stikine|Bulkley-Nechako|Fraser-Fort George|Northern Rockies', 'northern british columbia|north british columbia'],
  ['Greater Montreal', 'Montreal|Laval', 'montreal area|montreal and area|island of montreal|montreal island|west island'],
  // Across the river from Montreal, or from Quebec City.
  ['Rive-Sud', 'Montérégie|Chaudière-Appalaches', 'south shore of montreal|montreal south shore|south shore montreal|rive sud de montreal|rive sud de quebec'],
  ['Rive-Nord', 'Laurentides|Lanaudière', 'north shore of montreal|montreal north shore|north shore montreal|rive nord de montreal'],
  ['Beauce', 'Chaudière-Appalaches'],
  ['Abitibi', 'Abitibi-Témiscamingue'],
  ['Eastern Townships', 'Estrie', 'cantons de l est'],
  ['Laurentians', 'Laurentides'],
  ['Gaspésie', 'Gaspésie–Îles-de-la-Madeleine', 'gaspe peninsula'],
  ['Lac-Saint-Jean', 'Saguenay–Lac-Saint-Jean', 'lac st jean'],
  ['Halifax area', 'Halifax County', 'greater halifax|hrm|halifax regional municipality'],
  ['Cape Breton', 'Cape Breton County|Inverness County', 'cape breton island'],
  ['Annapolis Valley', 'Kings County|Annapolis County|Hants County'],
  ['The Maritimes', '@ns|nb|pe', 'maritimes|maritime provinces|maritime canada'],
  ['Atlantic Canada', '@ns|nb|pe|nl', 'atlantic provinces'],
  ['The Prairies', '@ab|sk|mb', 'prairies|prairie provinces|canadian prairies'],
  ['Western Canada', '@bc|ab|sk|mb', 'west canada'],
  ['Eastern Canada', '@on|qc|nb|ns|pe|nl', 'east canada'],
  ['Northern Canada', '@yt|nt|nu', 'territories|canadian territories|north canada|canada s north'],
]
