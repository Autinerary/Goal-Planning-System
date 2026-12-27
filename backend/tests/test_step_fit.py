"""Recommendation audiences. Synthetic listings only, mirrored in stepFit.test.mjs."""
import unittest
from typing import Any
from unittest import mock

from core.agents.tool_recommendation_agent import ToolRecommendationAgent
from core.step_fit import audience_matcher, own_students_only, step_matcher


STEP = {'id': 'step', 'name': 'Find a support group'}
SIBLINGS: dict[str, Any] = {
    'id': 's', 'name': 'Weeknight group', 'description': 'A program exclusively for siblings aged 4–18.',
    'rating': 5, 'reviews': 100, 'helpsWith': [{'points': ['A support group for adults']}],
}
PARENTS = {'id': 'p', 'name': 'Peer group', 'description': 'For parents and caregivers of autistic children.'}
STAFF = {'id': 't', 'name': 'Training group', 'description': 'For educators, health professionals and allies only.'}
CHILD = {'id': 'c', 'name': 'Afternoon group', 'description': 'Open to children and teens.'}
ADULT = {'id': 'a', 'name': 'Evening group', 'description': 'For autistic adults.'}


class AudienceTests(unittest.TestCase):
    def test_default_self_requires_participant_evidence_not_just_a_mention(self) -> None:
        for request in (STEP, dict(STEP, audience='self'), dict(STEP, description=(
                'My sister suggested this group. Ask a caregiver for a ride and talk about my child.'))):
            accepts = audience_matcher(request)
            for row in (
                SIBLINGS, PARENTS, CHILD, STAFF,
                {'name': 'Adult sibling support group'}, {'name': 'Caregiver-only workshop'},
                {'description': 'Weekly meetup for brothers & sisters of autistic adults.'},
                {'description': 'Open only to parents/guardians.'}, {'description': 'Allies only.'},
                {'description': 'Group for kids of all ages.'}, {'description': 'Ages: 4-18'},
                {'age_ranges': ['children_5_8', 'teens_13_17']}, {'ageRanges': ['preteens_9_12']},
                {'tags': ['siblings']}, {'tags': ['parent_support']},
            ):
                self.assertFalse(accepts(row), row)
            self.assertTrue(accepts({}))
            for row in (
                ADULT, {'description': 'For children and adults.'},
                {'description': 'For autistic adults, parents and caregivers.'},
                {'description': 'Led by professionals. We discuss siblings, children, parents and allies.'},
                {'description': 'Professional support. A parent or sibling can accompany you.'},
                {'description': 'Open to all ages. Parents can attend too.', 'tags': ['parent_support']},
                {'age_ranges': ['teens_13_17', 'young_adults_18_30']},
            ):
                self.assertTrue(accepts(row), row)

    def test_explicit_requests_and_the_planners_for_person_field(self) -> None:
        for fields, row in (
            ({'name': 'Find a support group for my younger sister'}, SIBLINGS),
            ({'goal': 'Join a sibling support group'}, SIBLINGS),
            ({'description': 'I want to meet others as a parent.'}, PARENTS),
            ({'audience': 'caregiver'}, PARENTS), ({'forPerson': 'their child'}, CHILD),
            ({'audience': 'child'}, CHILD), ({'name': 'Find a support group for my autistic child'}, CHILD),
            ({'name': 'Find a group for professionals'}, STAFF), ({'audience': 'ally'}, STAFF),
        ):
            self.assertTrue(audience_matcher({**STEP, **fields})(row), fields)
        for row in (SIBLINGS, PARENTS, STAFF, ADULT):
            self.assertFalse(audience_matcher(STEP, 'child')(row), row)
        self.assertFalse(audience_matcher({'name': 'Support group for adult siblings'})(SIBLINGS))
        self.assertFalse(audience_matcher({'name': 'Find a group for myself', 'forPerson': 'their child'})(CHILD))
        self.assertFalse(audience_matcher(STEP)({'description': 'For siblings of all ages.'}))
        self.assertTrue(step_matcher(STEP)('Compare the group for parents with your group.'))  # planner hint


class RecommendationPathTests(unittest.IsolatedAsyncioTestCase):
    async def test_both_model_options_and_fallback_use_the_same_audience(self) -> None:
        pool: list[dict[str, Any]] = [SIBLINGS, PARENTS, STAFF, ADULT,
                                      {'id': 'c', 'name': 'Afternoon group', 'ageRanges': ['children_5_8']},
                                      {'id': 'b', 'name': 'Tagged group', 'tags': ['siblings']},
                                      {'id': 'x', 'name': 'Unrelated clinic', 'description': 'For children.'}]
        for enabled in (False, True):
            for audience, expected, title in (('self', 'a', 'Evening group'), ('child', 'c', 'Afternoon group')):
                agent = ToolRecommendationAgent()
                choose = mock.AsyncMock(return_value={'S1': [1]})
                with mock.patch.object(agent, '_fetch_resource_pool', return_value=pool), \
                     mock.patch('core.llm.is_enabled', return_value=enabled), \
                     mock.patch('core.llm.complete_json', new=choose):
                    result = await agent._find_relevant_tools(STEP, [], {'audience': audience})
                self.assertEqual([row['id'] for row in result], [expected])
                if enabled:
                    choose.assert_awaited_once()
                    call = choose.await_args
                    assert call is not None
                    prompt = call.args[1]
                    self.assertIn(title, prompt)
                    for other in pool:
                        if other['id'] != expected:
                            self.assertNotIn(other['name'], prompt)
                else:
                    choose.assert_not_awaited()


class WordTests(unittest.TestCase):
    """The same cases as in frontend/lib/stepFit.test.mjs."""

    def test_a_word_and_its_plural_are_one_word(self) -> None:
        for step, listing in (
            ('Get help with your taxes', 'Free income tax clinic'), ('Find coaches', 'ADHD coach'),
            ('Visit nearby libraries', 'Toronto Public Library'), ('Look for part-time jobs', 'Student job board'),
            ('Track your headaches', 'A headache diary'), ('Try a class', 'Evening classes'),
        ):
            self.assertTrue(step_matcher({'name': step})(listing), step)
        self.assertFalse(step_matcher({'name': 'Walk around campus'})('Campus housing'), 'campus alone says nothing')

    def test_a_schools_own_service_is_for_its_students(self) -> None:
        step = {'name': 'Ask your college for exam accommodations'}
        for name in ('Humber Polytechnic — Learning Centre', 'University of Toronto — Accessibility Services',
                     'Université de Montréal — Soutien', 'NAIT — Peer Mentorship', 'Collège Boréal — Réussite scolaire'):
            self.assertTrue(own_students_only(name, step), name)
        for name in ('Toronto Public Library — Learning Centre', 'Tourette OCD Alberta Network (University of Calgary)', None, ''):
            self.assertFalse(own_students_only(name, step), name)
        for asked, name in (("Contact Humber's learning centre", 'Humber Polytechnic — Learning Centre'),
                            ('Email the University of Toronto', 'University of Toronto — Accessibility Services'),
                            ('Ask NAIT for a mentor', 'NAIT — Peer Mentorship')):
            self.assertFalse(own_students_only(name, {'name': asked}), asked)
        self.assertTrue(own_students_only('University of Toronto — ADHD Skills Group', {'name': 'Find a group in Toronto'}))
