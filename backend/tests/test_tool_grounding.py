"""Exercise the actual profile, approved pool, model shortlist, fallback and shelf with synthetic rows only."""

import json
import unittest
from types import SimpleNamespace
from typing import Any
from unittest import mock

from core.agents import tool_recommendation_agent as agent_module


Row = dict[str, Any]
STEP = {'id': 'step', 'name': 'Find a support group'}
LONDON = {'country': 'England', 'city': 'London'}


def listing(rid: str, **fields: Any) -> Row:
    return {'id': rid, 'name': f'{rid} group', 'description': 'A weekly peer group.', 'category': 'support_group',
            'status': 'approved', 'source_type': 'operator', 'location': LONDON,
            'contact_info': {'website': 'https://provider.invalid'}, **fields}


class Query:
    """Project only requested columns: a missing provenance field must break these tests."""

    def __init__(self, rows: list[Row], legacy: bool):
        self.rows = rows
        self.legacy = legacy

    def select(self, columns: str) -> 'Query':
        self.keys = [key.strip() for key in columns.split(',')]
        if self.legacy and 'import_batch' in self.keys:
            raise RuntimeError('missing import_batch')
        return self

    def eq(self, key: str, value: str) -> 'Query':
        return self.in_(key, [value])

    def in_(self, key: str, values: list[str]) -> 'Query':
        self.rows = [r for r in self.rows if r.get(key) in values]
        return self

    def limit(self, count: int) -> 'Query':
        self.rows = self.rows[:count]
        return self

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=[{k: r.get(k) for k in self.keys} for r in self.rows])


class PlanToolsTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.tables: dict[str, list[Row]] = {'resources': [], 'ratings': [], 'profiles': []}
        self.legacy = False
        self.agent = agent_module.ToolRecommendationAgent()
        self.enabled = mock.Mock(return_value=False)
        self.ask = mock.AsyncMock(return_value={})
        self.text = mock.AsyncMock(return_value='{}')
        for patch in (
            mock.patch.object(agent_module, 'get_supabase', return_value=self),
            mock.patch.object(agent_module, 'SERVICE_HUB_URL', 'https://hub.invalid/'),
            mock.patch('core.learning.get_tool_outcome_scores', new=mock.AsyncMock(return_value={})),
            mock.patch('core.llm.is_enabled', new=self.enabled),
            mock.patch('core.llm.complete_json', new=self.ask),
            mock.patch('core.llm.complete_text', new=self.text),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def table(self, name: str) -> Query:
        return Query(self.tables[name], self.legacy)

    async def plan(self, **profile: Any) -> Row:
        return await self.agent.recommend_tools(user_profile=profile, milestones=[STEP], barriers=['ADHD'])

    def assert_picks(self, plan: Row, *ids: str) -> None:
        self.assertCountEqual([t['resourceId'] for t in plan['recommendations']['step']], ids)
        shelf = [t['resourceId'] for group in plan['pit_stop_tools'].values() for t in group]
        self.assertCountEqual(shelf, ids)

    async def test_saved_or_supplied_place_scopes_model_and_fallback_before_ranking(self) -> None:
        self.tables['profiles'] = [{'id': 'person', 'location': {'city': 'London', 'countryCode': 'UK'}}]
        self.tables['resources'] = [
            listing('Ontario', location={'city': 'London', 'province': 'Ontario', 'country': 'Canada'}),
            listing('legacy', location={'city': 'London'}, geo_province='ON'),
            listing('province', location={'province': 'Ontario'}), listing('national', location={'country': 'CA'}),
            listing('wrong-city', location={'city': 'Manchester', 'country': 'GB'}),
            listing('city-only', location={'city': 'London'}), listing('missing', location=None),
            listing('conflict', location={**LONDON, 'country_code': 'CA'}),
            listing('wrong-province', location={**LONDON, 'province': 'ON'}),
            listing('sibling', tags=['siblings']), listing('youth', age_ranges=['teens_13_17']),
            listing('pending', status='pending'), listing('self', is_first_party=True),
            listing('right', location={'town': ' LONDON ', 'country_code': 'GB'}),
        ]
        for enabled in (False, True):
            self.enabled.return_value = enabled
            self.ask.return_value = {'S1': [1, 2, 99, 'Invented service']}
            self.assert_picks(await self.plan(id='person'), 'right')
        prompt = self.ask.await_args_list[0].args[1]
        self.assertIn('right group', prompt)
        for text in ('Canada', 'Ontario', 'wrong-city', 'missing', 'youth', 'sibling', 'pending', 'provider.invalid'):
            self.assertNotIn(text, prompt)
        # The same agent must not reuse an earlier requester’s saved place.
        self.enabled.return_value = False
        self.assert_picks(await self.plan(id='person', city='London', province='ON'), 'Ontario', 'legacy', 'province', 'national')
        # Nothing saved, or a town that could be in two countries: only what serves a whole country, never one town's.
        for unknown in ({'userId': 'absent'}, {'location': {'city': 'London'}}, {}):
            self.assert_picks(await self.plan(**unknown), 'national')
        # A place that contradicts itself, or a country nobody can read, still gets nothing.
        for unclear in ({'country': 'Canada', 'countryCode': 'GB'}, {'country': 'GB', 'province': 'ON'}, {'country': 'Narnia'}, 'London'):
            self.assert_picks(await self.plan(location=unclear))

    async def test_near_online_and_country_wide_services_count_and_say_where_they_are(self) -> None:
        toronto, mississauga = {'geo_lat': 43.65, 'geo_lng': -79.38}, {'lat': 43.59, 'lng': -79.64}
        self.tables['resources'] = [
            listing('near', location={'city': 'Toronto', 'province': 'Ontario'}, delivery='in_person', **toronto),
            listing('far', location={'city': 'Ottawa', 'province': 'Ontario', 'lat': 45.42, 'lng': -75.69}, delivery='in_person'),
            listing('far-online', location={'city': 'Ottawa', 'province': 'Ontario'}, delivery='both'),
            listing('other-province', location={'city': 'Vancouver', 'province': 'BC'}, delivery='online'),
            listing('anywhere', location={'country': 'Canada'}, delivery='online'),
        ]
        home = {'city': 'Mississauga', 'province': 'Ontario', **mississauga}
        self.enabled.return_value = True
        self.ask.return_value = {'S1': [1, 2, 3]}
        plan = await self.plan(location=home)
        self.assert_picks(plan, 'near', 'far-online', 'anywhere')
        prompt = self.ask.await_args_list[0].args[1]
        for line in ('Toronto, Ontario, near them', 'Ottawa, Ontario, online', 'Canada, online'):
            self.assertIn(line, prompt)
        places = {t['resourceId']: (t['place'], t['online']) for t in plan['recommendations']['step']}
        self.assertEqual(places, {'near': ('Toronto, Ontario', False), 'far-online': ('Ottawa, Ontario', True), 'anywhere': ('Canada', True)})
        # A plan can be shared: it never holds how close a service is, or any coordinates.
        self.assertNotRegex(json.dumps(plan), r'"(?:reach|geo_lat|geo_lng|lat|lng|delivery)"|near them|43\.|-79\.')
        self.enabled.return_value = False
        # No map point saved: the two towns' centres are near enough. Another province's service never crosses over.
        self.assert_picks(await self.plan(location={'city': 'Mississauga', 'province': 'ON'}), 'near', 'far-online', 'anywhere')
        self.assert_picks(await self.plan(location={'city': 'Thunder Bay', 'province': 'ON'}), 'far-online', 'anywhere')
        # No place at all: only what works from anywhere, whichever town it is run from.
        self.assert_picks(await self.plan(), 'far-online', 'other-province', 'anywhere')

    async def test_country_codes_names_and_unicode_cities_are_structured_not_inferred_from_prose(self) -> None:
        for country, code, city, label in (
            ('Nigeria', 'NG', 'Port Harcourt', 'Port Harcourt'), ('Brasil', 'BR', 'São Paulo', 'Sao Paulo'),
            ('日本', 'JP', '新宿区', '新宿区'), ('Colombia', 'CO', 'Medellín', 'Medellin'),
            ('India', 'IN', 'Mumbai', 'Mumbai'), ('Australia', 'AU', 'Sydney', 'Sydney'),
            ('U.S.A.', 'US', 'New York', 'New York'), ('South Africa', 'ZA', 'Cape Town', 'Cape Town'),
        ):
            with self.subTest(country=country):
                self.tables['resources'] = [
                    listing('local', location={'countryCode': code, 'municipality': label}),
                    listing('wrong', location={'country': country, 'city': 'Elsewhere'}),
                    listing('unknown', description=f'Group in {city}, {country}', location={'city': city}),
                    listing('other', location={'country': 'Canada', 'city': city}),
                    listing('no-city', location={'country': code}),
                ]
                self.assert_picks(await self.plan(location={'country': country, 'city': city}), 'local', 'no-city')
        self.ask.assert_not_awaited()
        self.text.assert_not_awaited()

    async def test_only_verified_costs_survive_operator_rated_and_legacy_reads(self) -> None:
        direct: Row = {'cost_source': 'listed', 'currency': 'GBP'}
        self.tables['resources'] = [
            listing('batch', **direct, price=0, import_batch='import-id'),
            listing('ref', **direct, cost_type='free', source_ref='operator:sample'),
            listing('direct', **direct, price='19.95'), listing('zero', **direct, price='0.00'),
            listing('rated', **direct, source_type='open_data', price=0),
        ]
        self.tables['ratings'] = [{'resource_id': 'rated', 'overall_score': n} for n in (4, 5)]
        result = await self.plan(location=LONDON)
        tools = result['recommendations']['step']
        self.assertEqual([t['resourceId'] for t in tools], ['zero', 'ref', 'direct', 'batch', 'rated'])
        self.assertEqual((tools[-1]['rating'], tools[-1]['reviews']), (4.5, 2))
        for t in tools + result['pit_stop_tools']['services']:
            rid = t['resourceId']
            self.assertEqual(t['url'], f'https://hub.invalid/resources/{rid}')
            if rid in ('direct', 'zero'):
                self.assertEqual((t['costType'], t['price']), ('paid', 19.95) if rid == 'direct' else ('free', 0))
                self.assertEqual((t['sourceType'], t['costSource'], t['currency']), ('operator', 'listed', 'GBP'))
            else:
                self.assertIsNone(t['costType'])
                self.assertIsNone(t['price'])
                # An import that says free is a guess to check first, never a price.
                self.assertEqual(t['usualCost'], 'free' if rid == 'ref' else None)
        self.assertNotRegex(json.dumps(result), r'provider\.invalid|source_ref|import_batch|operator:sample|import-id')
        self.legacy = True
        legacy = await self.plan(location=LONDON)
        self.assertEqual(legacy['total_tools'], 5)
        for t in legacy['recommendations']['step']:
            self.assertIsNone(t['costType'])
            self.assertIsNone(t['price'])

    async def test_fallback_approved_rows_do_not_promote_estimates_or_conflicts(self) -> None:
        self.tables['resources'] = [listing('community', source_type='other', cost_source='listed', price=0),
                                    listing('pending', status='pending')]
        plan = await self.plan(location=LONDON)
        self.assert_picks(plan, 'community')
        self.assertIsNone(plan['recommendations']['step'][0]['price'])
        self.tables['resources'] = [listing('usual', cost_source='usual', cost_type='free', price=0),
                                    listing('contradiction', cost_source='listed', cost_type='free', price=10)]
        for t in await self.agent_for_search():
            self.assertIsNone(t['price'])
            self.assertIsNone(t['costType'])

    async def agent_for_search(self) -> list[Row]:
        found = await agent_module.ToolRecommendationAgent().search_tools('group', [])
        self.assertEqual(len(found), 2)
        return found

    async def test_model_may_select_real_ids_and_excerpts_but_never_supply_output_text(self) -> None:
        self.enabled.return_value = True
        invented = 'Imaginary Clinic https://invented.invalid offers visits for $7'
        self.tables['resources'] = [
            listing('first', name='Peer group', description='The group meets weekly.'),
            listing('second', name='Peer group', description='The group meets monthly.'),
            listing('other', name='Bus planner', category='app', description='Compare bus fares.'),
        ]
        self.text.return_value = invented
        self.ask.side_effect = [
            {'S1': [2, 1, 3, invented], 'explanation': invented},
            {'T1': [[1, 1], [1, invented]], 'T2': [[True, 1], [1, 99]], 'T99': [[1, 1]],
             'tools': [{'name': 'Peer group', 'helpsWith': [{'category': 'ADHD', 'points': [invented]}]}]},
            {'example': 1, 'explanation': invented},
        ]
        result = await self.plan(location=LONDON)
        self.assertNotIn('Bus planner', self.ask.await_args_list[0].args[1])
        self.assertEqual(self.ask.await_count, 3)
        picks = result['recommendations']['step']
        self.assertEqual([t['resourceId'] for t in picks], ['second', 'first'])
        self.assertEqual(picks[0]['helpsWith'], [{'category': 'ADHD', 'points': ['The group meets monthly.']}])
        self.assertNotIn('helpsWith', picks[1])
        self.assertIn('The group meets monthly.', result['explanation'])
        self.assertNotRegex(json.dumps(result), r'Imaginary Clinic|invented\.invalid|\$7')