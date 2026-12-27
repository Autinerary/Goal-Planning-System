"""Tool Recommendation uses structured place evidence, never an assumed home country.

The pool had no place in it, so a person in Ontario was shown British Columbia's
services (27 October 2026: 81 of 90 top-three suggestions in a 30-step test were
from another province). No model and no database here: the pool is handed in.

Run from backend/:  python -m unittest tests.test_tool_place -v
"""
import asyncio
import unittest
from pathlib import Path
from unittest import mock

from core.agents.tool_recommendation_agent import ToolRecommendationAgent, province_code
from core.listing_place import place_of


def _tool(rid, province, name=None):
    return {"id": f"sh_{rid}", "resourceId": rid, "name": name or f"Autism support {rid}",
            "description": "Support for autistic adults and families", "category": "Support Group", "type": "service",
            "rating": None, "reviews": 0, "costType": None, "province": province}


POOL = [_tool("on1", "ON"), _tool("bc1", "BC"), dict(_tool("nat1", ""), country="Canada"),
    _tool("on2", "ON"), _tool("odd", None, "Listed with a city as its province")]


class _Rows:
    def __init__(self, data):
        self.data = data


class _Profiles:
    """Just enough of the Supabase client for select('location').eq('id', ...).limit(1).execute()."""

    def __init__(self, location):
        self.location = location
        self.asked = []

    def table(self, name):
        self.asked.append(name)
        return self

    def select(self, *_a):
        return self

    def eq(self, *_a):
        return self

    def limit(self, *_a):
        return self

    def execute(self):
        return _Rows([{"location": self.location}] if self.location is not None else [])


def _agent(province=None, supabase=None):
    agent = ToolRecommendationAgent()
    agent._resource_pool = [dict(t) for t in POOL]
    agent._province = province
    agent.supabase = supabase
    return agent


class ProvinceCodeTests(unittest.TestCase):
    def test_names_and_codes_as_the_app_reads_them(self):
        self.assertEqual(province_code("Ontario"), "ON")
        self.assertEqual(province_code(" on "), "ON")
        self.assertEqual(province_code("Québec"), "QC")
        self.assertEqual(province_code("PEI"), "PE")
        self.assertEqual(province_code(""), "")            # no province; not proof of coverage
        self.assertEqual(province_code(None), "")
        self.assertIsNone(province_code("St. James"))       # a city in the province field


class PlaceFilterTests(unittest.TestCase):
    def test_a_person_in_ontario_gets_ontario_and_national_services_only(self):
        agent = _agent("ON")
        with mock.patch("core.llm.is_enabled", return_value=False):
            tools = asyncio.run(agent._find_relevant_tools({"id": "m", "name": "Find an autism support group", "description": ""},
                                                           ["Autism"], {}))
            shelf = asyncio.run(agent._get_pit_stop_tools(["Autism"]))
        self.assertEqual({t["resourceId"] for t in tools}, {"on1", "on2", "nat1"})
        self.assertEqual({t["resourceId"] for group in shelf.values() for t in group}, {"on1", "on2", "nat1"})

    def test_standalone_ranking_without_a_person_remains_unscoped(self):
        agent = _agent(None)
        with mock.patch("core.llm.is_enabled", return_value=False):
            tools = asyncio.run(agent._find_relevant_tools({"id": "m", "name": "Find an autism support group", "description": ""},
                                                           ["Autism"], {}))
        self.assertEqual({t["resourceId"] for t in tools}, {"on1", "on2", "nat1", "bc1", "odd"})


class TownTests(unittest.TestCase):
    def test_a_town_and_its_province_give_a_rough_point_and_a_town_alone_never_does(self):
        toronto = place_of({"location": {"city": "Toronto", "province": "Ontario"}})
        self.assertAlmostEqual(toronto.km(place_of({"city": "Mississauga", "province": "ON"})), 22, delta=4)
        self.assertGreater(toronto.km(place_of({"city": "Barrie", "province": "ON"})), 50)
        for unclear in ({"city": "London"}, {"city": "London", "country": "GB"},
                        {"city": "Nowhere at all", "province": "ON"}):
            self.assertIsNone(place_of(unclear).lat)
        self.assertEqual(place_of({"city": "Toronto", "province": "ON", "location": {"lat": 43.7, "lng": -79.4}}).lat, 43.7)

    def test_a_canadian_town_with_no_province_is_the_largest_of_that_name(self):
        for city, region in (('Toronto', 'ON'), ('London', 'ON'), ('Montréal', 'QC')):
            place = place_of({'location': {'city': city, 'country': 'Canada'}})
            self.assertEqual((place.region, place.lat is not None), (region, True), city)
        self.assertEqual(place_of({'location': {'city': 'London'}}).region, '')
        self.assertEqual(place_of({'location': {'city': 'London', 'country': 'UK'}}).region, '')
        self.assertEqual(place_of({'location': {'city': 'Nowhereville', 'country': 'Canada'}}).region, '')

    def test_a_state_written_two_ways_is_one_state_and_a_town_decides_where_nothing_else_can(self):
        # As the web app has it (frontend/lib/moreTools.test.mjs).
        def reach(person, listing, **point):
            keys = ("city", "province", "country")
            return place_of({"location": dict(zip(keys, person))}).reach(place_of({"location": {**dict(zip(keys, listing)), **point}}))

        new_york = ("New York", "New York", "United States")
        self.assertEqual(reach(new_york, ("New York", "NY", "US")), "in")
        self.assertIsNone(reach(new_york, ("Newark", "NJ", "US")))
        self.assertEqual(reach(("Detroit", "Michigan", "United States"), ("Detroit", "MI", None)), "in", "the state and no country")
        self.assertIsNone(reach(("Windsor", "ON", None), ("Detroit", "MI", None)))
        sydney = ("Sydney", "New South Wales", "Australia")
        self.assertEqual(reach(sydney, ("Sydney", "NSW", "Australia")), "in")
        self.assertIsNone(reach(sydney, ("Dubbo", "NSW", "Australia")))
        home = place_of({"location": {**dict(zip(("city", "province", "country"), sydney)), "lat": -33.87, "lng": 151.21}})
        self.assertEqual(home.reach(place_of({"location": {"city": "Parramatta", "province": "NSW", "country": "Australia", "lat": -33.81, "lng": 151.0}})), "near")
        # Two codes can be compared: São Paulo isn't in RJ.
        self.assertIsNone(reach(("São Paulo", "SP", "Brazil"), ("São Paulo", "RJ", "Brazil")))

    def test_the_town_list_is_resourcehubs(self):
        ours, theirs = (Path(__file__).parents[n] / path for n, path in
                        ((1, "core/data/places.json"), (2, "servicehub-mvp/lib/search/places.json")))
        if theirs.exists():      # the backend deploys on its own
            self.assertEqual(ours.read_bytes(), theirs.read_bytes())


class StepRankingTests(unittest.TestCase):
    """The barriers-only fit score no longer decides a step's suggestions (27 October 2026: with it, college
    accessibility offices came first for "register with the Ontario Autism Program", respite and riding)."""

    def test_the_step_decides_not_a_score_about_the_barriers(self):
        agent = ToolRecommendationAgent()
        agent._province = None
        agent._resource_pool = [
            {**_tool("college", "ON", "Northern College Accessibility Services"), "category": "Education Support",
             "description": "Academic accommodations for college students with autism and ADHD"},
            {**_tool("swim", "ON", "Adapted Swim Lessons"), "category": "Swimming",
             "description": "Adapted swimming lessons with instructors trained to teach autistic children"},
        ]

        async def fit_for_the_college(pool, barriers):     # what the model's barriers-only score said
            return {"sh_college": 1.0, "sh_swim": 0.0}

        agent._barrier_fit_scores = fit_for_the_college
        with mock.patch("core.llm.is_enabled", return_value=True), mock.patch("core.llm.complete_json", return_value={}):
            tools = asyncio.run(agent._find_relevant_tools(
                {"id": "m", "name": "Find adapted swimming lessons",
                 "description": "Look for swimming lessons with instructors trained to teach autistic children."},
                ["Autism"], {}))
            shelf = asyncio.run(agent._get_pit_stop_tools(["Autism"]))
        self.assertEqual(tools[0]["resourceId"], "swim")
        # The Pit Stop shelf is about the person's barriers, so it still follows the fit.
        self.assertEqual(shelf["services"][0]["resourceId"], "college")


class WhereThePersonLivesTests(unittest.TestCase):
    def test_from_the_request_when_it_carries_a_place(self):
        agent = _agent(supabase=_Profiles({"province": "BC"}))
        self.assertEqual(asyncio.run(agent._person_province({"location": {"province": "Ontario"}})), "ON")
        self.assertEqual(asyncio.run(agent._person_province({"province": "ab"})), "AB")
        self.assertEqual(agent.supabase.asked, [])          # no need to read the profile row

    def test_from_the_profile_row_otherwise(self):
        agent = _agent(supabase=_Profiles({"city": "Toronto", "province": "Ontario"}))
        self.assertEqual(asyncio.run(agent._person_province({"id": "user-1"})), "ON")
        self.assertEqual(agent.supabase.asked, ["profiles"])

    def test_an_explicit_non_canadian_or_conflicting_country_never_falls_back_to_ontario(self):
        db = _Profiles({"province": "ON"})
        agent = _agent(supabase=db)
        for loc in ({"city": "London", "country": "England"}, {"country_code": "GB", "province": "ON"},
                    {"country": "Canada", "countryCode": "GB", "province": "ON"}):
            self.assertIsNone(asyncio.run(agent._person_province({"id": "user-1", "location": loc})))
            self.assertEqual(agent._for_place(POOL), [])
        self.assertEqual(db.asked, [])

    def test_unknown_when_there_is_nothing_to_go_on(self):
        self.assertIsNone(asyncio.run(_agent(supabase=_Profiles(None))._person_province({"id": "user-1"})))
        self.assertIsNone(asyncio.run(_agent(supabase=_Profiles({"province": ""}))._person_province({"id": "user-1"})))
        self.assertIsNone(asyncio.run(_agent(supabase=_Profiles({"province": "St. James"}))._person_province({"id": "u"})))
        with mock.patch("core.agents.tool_recommendation_agent.get_supabase", return_value=None):
            self.assertIsNone(asyncio.run(_agent()._person_province({})))
            self.assertIsNone(asyncio.run(_agent()._person_province({"id": "user-1"})))


if __name__ == "__main__":
    unittest.main()
